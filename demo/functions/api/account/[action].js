// Accounts, only for whoever chose to sign in with Google (src/account.js). What is kept: info.html#privacy.
// Every query takes the user from the session in the cookie, never from what the browser says
import { verify } from '../../../server/google.js';
import { CLIENT_ID } from '../../../server/google-id.js';

const SESSION = '__Host-session', NONCE = '__Host-nonce';
const DAYS = 90; // a session
const MAX_SESSIONS = 10; // of one user, the latest ones
const MAX_RESULTS = 1000; // of one user in a day; a real day is far below
const SHOWN = 2000; // the latest results, for the personal page
const MODES = ['training', 'game', 'daily'], LEVELS = ['regular', 'pro'], CAMERAS = ['day', 'thermal'], CRAFTS = ['plane', 'drone'];

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const hash = async (text) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
const cookie = (name, value, seconds) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`;
const cookieOf = (request, name) => new RegExp(`(?:^|;\\s*)${name}=([0-9a-f]{64})(?:;|$)`).exec(request.headers.get('Cookie') ?? '')?.[1];
const answer = (body, status = 200, cookies = []) => {
  const response = new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Cache-Control': 'no-store', ...(body !== null && { 'Content-Type': 'application/json' }) } });
  for (const c of cookies) response.headers.append('Set-Cookie', c);
  return response;
};
const cleanName = (name) => String(name ?? '').replace(/[^\p{L}\p{M}\p{N} '"־-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 24);

async function userOf(request, env) {
  const token = cookieOf(request, SESSION);
  return token ? env.DB.prepare(`SELECT u.id, u.name, u.seen < date('now') AS late FROM sessions s JOIN users u ON u.id = s.user
    WHERE s.hash = ? AND s.created > datetime('now', '-${DAYS} days')`).bind(await hash(token)).first() : null;
}
// Once a day at most, so it costs one row
const seen = (env, user) => (user.late ? [env.DB.prepare("UPDATE users SET seen = date('now') WHERE id = ?").bind(user.id)] : []);

// Without a session
const OPEN = {
  // The browser keeps a random number in a cookie, and Google signs only its hash: a stolen token is no use in another browser
  async nonce() {
    const secret = random();
    return answer({ nonce: await hash(secret) }, 200, [cookie(NONCE, secret, 3600)]);
  },
  async signin({ request, env }, body) {
    const secret = cookieOf(request, NONCE);
    const nonce = secret && await hash(secret);
    let google;
    try { google = await verify(body.credential, CLIENT_ID, nonce); } catch { return answer(null, 503); }
    if (!google) return answer(null, 401);
    const db = env.DB;
    if (!await db.prepare('INSERT OR IGNORE INTO signins (nonce) VALUES (?) RETURNING nonce').bind(nonce).first()) return answer(null, 401); // used before
    // The name only at the first time: whoever changed or emptied it keeps the change
    const user = await db.prepare(`INSERT INTO users (id, sub, name) VALUES (?, ?, ?) ON CONFLICT (sub) DO UPDATE SET seen = date('now') RETURNING id, name`)
      .bind(crypto.randomUUID(), google.sub, cleanName(google.given_name)).first();
    const token = random();
    const old = "SELECT id FROM users WHERE seen < date('now', '-1 year')";
    await db.batch([
      db.prepare('INSERT INTO sessions (hash, user) VALUES (?, ?)').bind(await hash(token), user.id),
      db.prepare(`DELETE FROM sessions WHERE user = ?1 AND hash NOT IN (SELECT hash FROM sessions WHERE user = ?1 ORDER BY created DESC LIMIT ${MAX_SESSIONS})`).bind(user.id),
      db.prepare("DELETE FROM signins WHERE created < datetime('now', '-1 day')"),
      // Looking for old rows reads the whole table, so only about one sign-in in fifty does it
      ...(Math.random() < 0.02 ? [`DELETE FROM results WHERE user IN (${old})`, `DELETE FROM sessions WHERE user IN (${old}) OR created < datetime('now', '-${DAYS} days')`,
        "DELETE FROM users WHERE seen < date('now', '-1 year')"].map((q) => db.prepare(q)) : []),
    ]);
    return answer({ ...user, now: Date.now() }, 200, [cookie(SESSION, token, DAYS * 86400), cookie(NONCE, '', 0)]);
  },
  async signout({ request, env }) {
    const token = cookieOf(request, SESSION);
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(await hash(token)).run();
    return answer(null, 204, [cookie(SESSION, '', 0)]);
  },
};

// The start of the game. The day of a daily challenge is its midnight in UTC, up to three hours after its start in Israel
const gameOf = (r) => (r.mode !== 'training' && Number.isInteger(r.game) && r.game > r.at - 2 * 86400000 && r.game < r.at + 86400000 ? r.game : null);

// With a session
const MINE = {
  async results({ env }, body, user) {
    if (body.user !== user.id) return answer(null, 409); // another tab signed in to another account meanwhile
    if (!Array.isArray(body.results) || body.results.length > 60) return answer(null, 400);
    const now = Date.now(); // a result older than a day is refused, so the count below covers everything that can be written
    const rows = body.results.filter((r) => r && Number.isInteger(r.at) && r.at > now - 86400000 && r.at < now + 600000 && typeof r.hit === 'boolean'
      && Number.isFinite(r.seconds) && r.seconds >= 0 && MODES.includes(r.mode) && CAMERAS.includes(r.camera) && CRAFTS.includes(r.craft));
    if (!rows.length) return answer(null, 204);
    const { n } = await env.DB.prepare('SELECT count(*) AS n FROM results WHERE user = ? AND at > ?').bind(user.id, now - 86400000).first();
    if (n + rows.length > MAX_RESULTS) return answer(null, 429);
    await env.DB.batch([...seen(env, user), ...rows.map((r) => env.DB.prepare(`INSERT INTO results (user, at, area, mode, level, hit, seconds, camera, craft, game, distance)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`).bind(user.id, r.at, cleanName(r.area) || null, r.mode, LEVELS.includes(r.level) ? r.level : null,
      r.hit ? 1 : 0, Math.round(Math.min(r.seconds, 3600) * 1000) / 1000, r.camera, r.craft, gameOf(r), !r.hit && Number.isInteger(r.distance) && r.distance >= 0 ? Math.min(r.distance, 100000) : null))]);
    return answer(null, 204);
  },
  async name({ env }, body, user) {
    const name = cleanName(body.name);
    await env.DB.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, user.id).run();
    return answer({ name });
  },
  async delete({ env }, body, user) {
    await env.DB.batch(['DELETE FROM results WHERE user = ?', 'DELETE FROM sessions WHERE user = ?', 'DELETE FROM users WHERE id = ?'].map((q) => env.DB.prepare(q).bind(user.id)));
    return answer(null, 204, [cookie(SESSION, '', 0)]);
  },
};

export async function onRequestPost(context) {
  const { request, env, params } = context;
  // Only from our own pages. Another site cannot send this kind of content without asking, and we never agree
  if (request.headers.get('Origin') !== new URL(request.url).origin || !/^application\/json\b/.test(request.headers.get('Content-Type') ?? '')) return answer(null, 403);
  if (!CLIENT_ID) return answer(null, 404);
  if (Number(request.headers.get('Content-Length')) > 40000) return answer(null, 413); // before reading it
  const raw = await request.text();
  if (raw.length > 20000) return answer(null, 413);
  let body;
  try { body = JSON.parse(raw); } catch { /* below */ }
  if (body === null || typeof body !== 'object') return answer(null, 400);
  if (Object.hasOwn(OPEN, params.action)) return OPEN[params.action](context, body);
  if (!Object.hasOwn(MINE, params.action)) return answer(null, 404);
  const user = await userOf(request, env);
  return user ? MINE[params.action](context, body, user) : answer(null, 401);
}

// me: who is signed in. stats: also the results, for the personal page
export async function onRequestGet({ request, env, params }) {
  if (!['me', 'stats'].includes(params.action)) return answer(null, 404);
  const user = await userOf(request, env);
  if (!user) return answer(null, 401, [cookie(SESSION, '', 0)]);
  const update = seen(env, user);
  if (update.length) await env.DB.batch(update);
  const me = { id: user.id, name: user.name, now: Date.now() };
  if (params.action === 'me') return answer(me);
  const { results } = await env.DB.prepare(`SELECT at, area, mode, level, hit, seconds, camera, craft, game, distance FROM results WHERE user = ? ORDER BY at DESC LIMIT ${SHOWN}`).bind(user.id).all();
  return answer({ ...me, results, more: results.length === SHOWN });
}
