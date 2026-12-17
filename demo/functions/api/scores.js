// The table of the week. One row for every browser: its best game. No accounts, only a nickname
const TOP = 10;
const REGIONS = ['tlv', 'beirut', 'south', 'gaza'];
const MAX_PLAYERS = 20000; // a week; stops someone from filling the database
const BAD = /זונ|שרמוט|כוס ?א|מניאק|זין|נאצ|היטלר|מוות ל|fuck|shit|bitch|nazi|hitler|porn|http|www|\.com/i;
const bad = (status) => new Response(null, { status });

// The same as in src/round.js. The server counts again, so a made up total is not accepted
const points = ({ hit, time }) => (hit ? Math.round(500 + 500 * Math.min(1, Math.exp((5 - time) / 25))) : 0);
// Weeks start on Sunday
const week = () => { const d = new Date(); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d.toISOString().slice(0, 10); };
const cleanName = (name) => String(name ?? '').replace(/[^\p{L}\p{N} '"־-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 24);

async function table(env, player) {
  const now = week();
  const { results } = await env.DB.prepare('SELECT name, score, hits, seconds, player = ? AS me FROM scores WHERE week = ? ORDER BY score DESC, created LIMIT ?').bind(player, now, TOP).all();
  const mine = await env.DB.prepare('SELECT name, score FROM scores WHERE week = ? AND player = ?').bind(now, player).first();
  const place = mine ? (await env.DB.prepare('SELECT count(*) AS n FROM scores WHERE week = ? AND score > ?').bind(now, mine.score).first()).n + 1 : null;
  return Response.json({ top: results, mine: mine && { ...mine, place } }, { headers: { 'Cache-Control': 'no-store' } });
}
const isPlayer = (id) => /^[\w-]{16,40}$/.test(id ?? '');

export async function onRequestPost({ request, env }) {
  const raw = await request.text();
  if (raw.length > 2000) return bad(413);
  let body;
  try { body = JSON.parse(raw); } catch { return bad(400); }
  if (!isPlayer(body?.player)) return bad(400);
  const name = cleanName(body.name);
  if (name.length < 2 || BAD.test(name)) return bad(422);
  // Only a new name for the row that is already there
  if (!body.results) {
    await env.DB.prepare('UPDATE scores SET name = ? WHERE week = ? AND player = ?').bind(name, week(), body.player).run();
    return table(env, body.player);
  }
  const results = body.results;
  if (!Array.isArray(results) || results.length !== 5 || !REGIONS.includes(body.region)) return bad(400);
  // Nobody finds a house in a second and a half
  if (results.some((r) => typeof r?.hit !== 'boolean' || !(r.time >= (r.hit ? 1.5 : 0) && r.time < 3600))) return bad(400);
  const score = results.reduce((sum, r) => sum + points(r), 0);
  const hits = results.filter((r) => r.hit).length;
  const seconds = results.reduce((sum, r) => sum + r.time, 0) / 5;
  if (score) {
    const { n } = await env.DB.prepare('SELECT count(*) AS n FROM scores WHERE week = ?').bind(week()).first();
    if (n >= MAX_PLAYERS) return bad(429);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM scores WHERE created < datetime('now', '-60 days')"),
      env.DB.prepare(`INSERT INTO scores (week, player, name, score, hits, seconds, region) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (week, player) DO UPDATE SET name = excluded.name, score = excluded.score, hits = excluded.hits, seconds = excluded.seconds, region = excluded.region, created = datetime('now')
        WHERE excluded.score > scores.score`).bind(week(), body.player, name, score, hits, seconds, body.region),
    ]);
  }
  return table(env, body.player);
}
