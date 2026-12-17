import { netOf } from '../../server/net.js';
// The tables. One row for every browser in each: its best game of the week, or its only try at the challenge of the day.
// Two levels, a table for each. No accounts, only a nickname
const TOP = 10;
const REGIONS = ['tlv', 'beirut', 'south', 'gaza'];
const MAX_PLAYERS = 20000; // a week; stops someone from filling the database
const BAD = /זונ|שרמוט|כוס ?א|מניאק|זין|נאצ|היטלר|מוות ל|fuck|shit|bitch|nazi|hitler|porn|http|www|\.com/i;
const bad = (status) => new Response(null, { status });
// What looks like cheating or a bad name is noted for the admin page (session '-' = from the server)
const note = async (env, request, why, body) => env.DB.prepare("INSERT INTO batches (session, items) VALUES ('-', ?)")
  .bind(JSON.stringify([{ kind: 'abuse', data: { why, player: String(body?.player ?? '').slice(0, 40), name: String(body?.name ?? '').slice(0, 40), net: await netOf(request) } }])).run().catch(() => {});

// The same as in src/round.js. The server counts again, so a made up total is not accepted
const points = ({ hit, time }) => (hit ? Math.round(500 + 500 * Math.min(1, Math.exp((5 - time) / 25))) : 0);
// Weeks start on Sunday
const week = () => { const d = new Date(); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d.toISOString().slice(0, 10); };
// The day changes at midnight in Israel. Yesterday still counts, for whoever began before midnight
const day = (back = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() - back * 86400000));
// The name of a table, kept in the column "week": 2026-12-13, 2026-12-13/pro, day-2026-12-17, day-2026-12-17/pro
const boards = () => [week(), `day-${day()}`, `day-${day(1)}`].flatMap((b) => [b, `${b}/pro`]);
const boardOf = ({ mode, level, day: d }) => `${mode === 'daily' ? `day-${d}` : week()}${level === 'pro' ? '/pro' : ''}`;
const cleanName = (name) => String(name ?? '').replace(/[^\p{L}\p{N} '"־-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 24);

// For the challenge of the day: how this result stands among everyone who played the challenge at this level on any day,
// so that it says something also while there are few players today. Once a game (it reads many rows)
async function past(env, now, score) {
  const pro = now.endsWith('/pro');
  const { n, below } = await env.DB.prepare(`SELECT count(*) AS n, sum(score < ?) AS below FROM scores
    WHERE week LIKE 'day-%' AND (week LIKE '%/pro') = ? AND created > datetime('now', '-30 days')`).bind(score, pro ? 1 : 0).first();
  return n >= 10 ? { players: n, better: Math.round((100 * (below ?? 0)) / n) } : null;
}

async function table(env, player, now, compare = false) {
  const { results } = await env.DB.prepare('SELECT name, score, hits, seconds, player = ? AS me FROM scores WHERE week = ? ORDER BY score DESC, created LIMIT ?').bind(player, now, TOP).all();
  const mine = await env.DB.prepare('SELECT name, score FROM scores WHERE week = ? AND player = ?').bind(now, player).first();
  const place = mine ? (await env.DB.prepare('SELECT count(*) AS n FROM scores WHERE week = ? AND score > ?').bind(now, mine.score).first()).n + 1 : null;
  const all = compare && mine && now.startsWith('day-') ? await past(env, now, mine.score) : null;
  return Response.json({ top: results, mine: mine && { ...mine, place }, past: all }, { headers: { 'Cache-Control': 'no-store' } });
}
const isPlayer = (id) => /^[\w-]{16,40}$/.test(id ?? '');

export async function onRequestPost({ request, env }) {
  const raw = await request.text();
  if (raw.length > 2000) return bad(413);
  let body;
  try { body = JSON.parse(raw); } catch { return bad(400); }
  if (!isPlayer(body?.player)) return bad(400);
  const name = cleanName(body.name);
  if (name.length < 2 || BAD.test(name)) { if (BAD.test(name)) await note(env, request, 'שם פוגעני', body); return bad(422); }
  const board = boardOf(body);
  if (!boards().includes(board)) return bad(400);
  // Without results: only the table, and a new name for the rows that are already there
  if (!body.results) {
    const names = boards();
    await env.DB.prepare(`UPDATE scores SET name = ? WHERE player = ? AND week IN (${names.map(() => '?').join()})`).bind(name, body.player, ...names).run();
    return table(env, body.player, board);
  }
  const results = body.results;
  if (!Array.isArray(results) || results.length !== 5 || !REGIONS.includes(body.region)) return bad(400);
  // Nobody finds a house in a second and a half
  if (results.some((r) => typeof r?.hit !== 'boolean' || !(r.time >= (r.hit ? 1.5 : 0) && r.time < 3600))) { await note(env, request, 'תוצאה בלתי אפשרית', body); return bad(400); }
  const score = results.reduce((sum, r) => sum + points(r), 0);
  const hits = results.filter((r) => r.hit).length;
  const seconds = results.reduce((sum, r) => sum + r.time, 0) / 5;
  if (score) {
    const { n } = await env.DB.prepare('SELECT count(*) AS n FROM scores WHERE week = ?').bind(board).first();
    if (n >= MAX_PLAYERS) { await note(env, request, 'הצפה של הטבלה', body); return bad(429); }
    await env.DB.batch([
      env.DB.prepare("DELETE FROM scores WHERE created < datetime('now', '-60 days')"),
      env.DB.prepare(`INSERT INTO scores (week, player, name, score, hits, seconds, region) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (week, player) DO UPDATE SET name = excluded.name, score = excluded.score, hits = excluded.hits, seconds = excluded.seconds, region = excluded.region, created = datetime('now')
        WHERE excluded.score > scores.score AND scores.week NOT LIKE 'day-%'`).bind(board, body.player, name, score, hits, seconds, body.region),
    ]);
  }
  return table(env, body.player, board, Array.isArray(body.results));
}
