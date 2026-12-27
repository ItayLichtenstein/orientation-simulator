// Checks the accounts (functions/api/account) on a local D1 of wrangler, in a copy with a made-up client ID and Google keys made here.
// Nothing leaves this computer. WRANGLER=<node_modules that holds wrangler> node tools/accounts-check.mjs
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEMO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), MODULES = path.resolve(process.env.WRANGLER ?? 'node_modules');
const { getPlatformProxy } = createRequire(path.join(MODULES, 'x.js'))('wrangler');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'accounts-')), HOME = 'https://site.test', CLIENT = 'test-client';
for (const f of ['functions', 'server', 'migrations']) fs.cpSync(path.join(DEMO, f), path.join(dir, f), { recursive: true });
fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
fs.writeFileSync(path.join(dir, 'server/google-id.js'), `export const CLIENT_ID = '${CLIENT}';`);
const config = path.join(dir, 'wrangler.json');
fs.writeFileSync(config, JSON.stringify({ name: 'check', compatibility_date: '2026-12-01', d1_databases: [{ binding: 'DB', database_name: 'check', database_id: 'check', migrations_dir: 'migrations' }] }));
process.env.WRANGLER_SEND_METRICS = 'false';
const made = spawnSync(path.join(MODULES, '.bin/wrangler'), ['d1', 'migrations', 'apply', 'check', '--local', '--config', config], { cwd: dir, encoding: 'utf8', env: { ...process.env, CI: '1' } });
if (made.status) throw new Error(made.stdout + made.stderr);
const proxy = await getPlatformProxy({ configPath: config, persist: { path: path.join(dir, '.wrangler/state/v3') } });
const db = proxy.env.DB;

const pair = () => crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const good = await pair(), other = await pair();
let asked = 0;
globalThis.fetch = async (url) => {
  if (url !== 'https://www.googleapis.com/oauth2/v3/certs') throw new Error(`unexpected request: ${url}`);
  asked++;
  return Response.json({ keys: [{ ...await crypto.subtle.exportKey('jwk', good.publicKey), kid: 'k1' }] }, { headers: { 'Cache-Control': 'public, max-age=20000' } });
};
const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
async function token(nonce, body = {}, { key = good, head = {} } = {}) {
  const text = `${b64({ alg: 'RS256', kid: 'k1', ...head })}.${b64({ iss: 'https://accounts.google.com', aud: CLIENT, sub: '1', given_name: 'דנה', exp: Math.floor(Date.now() / 1000) + 3600, nonce, ...body })}`;
  return `${text}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key.privateKey, Buffer.from(text))).toString('base64url')}`;
}
const api = await import(pathToFileURL(path.join(dir, 'functions/api/account/[action].js')));
let written = 0;
const counting = { prepare: (q) => db.prepare(q), batch: async (l) => { const r = await db.batch(l); written += r.reduce((s, x) => s + x.meta.rows_written, 0); return r; } };
async function call(action, { cookie = '', body, origin = HOME, type = 'application/json' } = {}) {
  const headers = { Cookie: cookie, ...(body !== undefined && { 'Content-Type': type, ...(origin && { Origin: origin }) }) };
  const request = new Request(`${HOME}/api/account/${action}`, { method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  // Request drops the Cookie and Origin headers outside a browser in some versions: hand them over as they are
  const seen = { url: request.url, headers: new Headers(headers), text: () => request.text() };
  const response = await api[body === undefined ? 'onRequestGet' : 'onRequestPost']({ request: seen, env: { DB: counting }, params: { action } });
  const cookies = response.headers.getSetCookie();
  return { status: response.status, cookies, jar: cookies.map((c) => c.split(';')[0]).join('; '), json: response.status === 200 ? await response.json() : null };
}
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${more}`); };
const count = async (table) => (await db.prepare(`SELECT count(*) AS n FROM ${table}`).first()).n;
async function signIn(body, options, change = (x) => x) {
  const first = await call('nonce', { body: {} });
  const credential = change(await token(first.json.nonce, body, options));
  return { credential, first, ...await call('signin', { cookie: first.jar, body: { credential } }) };
}

try {
  // ---------- tokens ----------
  const now = Math.floor(Date.now() / 1000);
  for (const [name, body, options, change] of [
    ['signed by another key', {}, { key: other }], ['body changed after signing', {}, {}, (t) => { const p = t.split('.'); p[1] = b64({ ...JSON.parse(Buffer.from(p[1], 'base64url')), sub: '2' }); return p.join('.'); }],
    ['alg none', {}, { head: { alg: 'none' } }, (t) => `${t.split('.').slice(0, 2).join('.')}.`], ['alg HS256', {}, { head: { alg: 'HS256' } }], ['unknown key', {}, { head: { kid: 'k9' } }],
    ['audience of another site', { aud: 'another' }], ['audience list', { aud: [CLIENT] }], ['another issuer', { iss: 'https://evil.test' }], ['expired', { exp: now - 1 }], ['no expiry', { exp: undefined }],
    ['wrong nonce', { nonce: 'x' }], ['no nonce', { nonce: undefined }], ['no user', { sub: undefined }], ['not a token', {}, {}, () => 'abc']]) {
    const r = await signIn(body, options, change);
    check(`refused: ${name}`, r.status === 401 && !r.cookies.length, r.status);
  }
  check('nothing was written by refused tokens', !await count('users') && !await count('sessions'));
  const a = await signIn();
  check('a good token opens a session', a.status === 200 && a.json.name === 'דנה');
  check('cookie flags', /^__Host-session=[0-9a-f]{64}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=7776000$/.test(a.cookies[0]));
  check('replay with the same cookie refused', (await call('signin', { cookie: a.first.jar, body: { credential: a.credential } })).status === 401);
  check('the token in another browser refused', (await call('signin', { cookie: (await call('nonce', { body: {} })).jar, body: { credential: a.credential } })).status === 401);
  check('without the cookie refused', (await call('signin', { body: { credential: a.credential } })).status === 401);
  check('the keys are kept between sign-ins', asked <= 2, asked);
  const raw = a.jar.match(/session=(\w+)/)[1];
  check('only the hash of the session is in the database', !JSON.stringify((await db.prepare('SELECT * FROM sessions').all()).results).includes(raw));

  // ---------- requests ----------
  const T = Date.now();
  const row = (at, more) => ({ at, hit: true, seconds: 12.34, area: 'תל אביב', mode: 'game', level: 'pro', camera: 'thermal', craft: 'plane', game: T, ...more });
  const A = { cookie: a.jar }, send = (who, user, results, more) => call('results', { ...who, body: { user, results }, ...more });
  check('another origin refused', (await send(A, a.json.id, [row(T)], { origin: 'https://evil.test' })).status === 403);
  check('no origin refused', (await send(A, a.json.id, [row(T)], { origin: '' })).status === 403);
  check('not JSON refused', (await send(A, a.json.id, [row(T)], { type: 'text/plain' })).status === 403);
  check('broken JSON refused', (await call('results', { ...A, body: '{' })).status === 400);
  check('too large refused', (await call('results', { ...A, body: `{"x":"${'a'.repeat(21000)}"}` })).status === 413);
  check('no session refused', (await send({}, a.json.id, [row(T)])).status === 401);
  written = 0;
  check('five results kept', (await send(A, a.json.id, [0, 1, 2, 3, 4].map((i) => row(T + i)))).status === 204 && await count('results') === 5);
  console.log(`     rows written for a round of five: ${written}`);
  check('sent twice, kept once', (await send(A, a.json.id, [row(T)])).status === 204 && await count('results') === 5);
  await send(A, a.json.id, [row(T + 9, { hit: 1 }), row(T + 9, { mode: 'x' }), row(T - 9e8), row(T + 9e8), row(1.5), null, row(T + 9, { seconds: -1 })]);
  check('impossible results are left out', await count('results') === 5);

  const kept = async (at) => db.prepare('SELECT game, distance, seconds FROM results WHERE at = ?').bind(at).first();
  await send(A, a.json.id, [row(T + 11, { hit: false, distance: 84 }), row(T + 12, { distance: 84 }), row(T + 13, { mode: 'training' }), row(T + 14, { hit: false, distance: -1, game: 'x' }), row(T + 15, { hit: false, distance: 1e9, game: 1 }), row(T + 16, { hit: false, distance: 1.5, game: T + 9e8 }), row(T + 17, { mode: 'daily', game: T + 3 * 3600000 })]);
  const seen = await Promise.all([11, 12, 13, 14, 15, 16, 17].map((i) => kept(T + i)));
  check('the distance only of a miss, in whole metres', JSON.stringify(seen.map((r) => r.distance)) === '[84,null,null,null,100000,null,null]');
  check('the game: not in training, and only near the result', JSON.stringify(seen.map((r) => r.game)) === JSON.stringify([T, T, null, null, null, null, T + 3 * 3600000]));
  check('the time exact enough for the points', seen[0].seconds === 12.34);
  check('both come back to the page', (await call('stats', A)).json.results.some((r) => r.distance === 84 && r.game === T));
  await db.prepare('DELETE FROM results WHERE at > ?').bind(T + 10).run();
  await send(A, a.json.id, [row(T - 2 * 86400000)]);
  check('older than a day is left out, so the limit of a day holds', await count('results') === 5);

  // ---------- another user ----------
  const b = await signIn({ sub: '2', given_name: 'אורי' }), B = { cookie: b.jar };
  check('another Google account is another user', b.json.id !== a.json.id);
  check("B does not see A's results", (await call('stats', B)).json.results.length === 0);
  check("B cannot write to A", (await send(B, a.json.id, [row(T + 20)])).status === 409 && await count('results') === 5);
  await call('name', { ...B, body: { name: 'x', id: a.json.id, user: a.json.id } });
  check("B cannot rename A", (await call('me', A)).json.name === 'דנה');
  await send(B, b.json.id, [row(T + 30)]);
  check('B deletes only B', (await call('delete', { ...B, body: { id: a.json.id, user: a.json.id } })).status === 204 && await count('results') === 5 && await count('users') === 1);
  check("B's session is dead", (await call('me', B)).status === 401);

  // ---------- name, sign-out, limits, deletion ----------
  check('name can be emptied, and stays so at the next sign-in', (await call('name', { ...A, body: { name: '<b>' } })).json.name === 'b' && (await call('name', { ...A, body: { name: '' } })).json.name === '' && (await signIn()).json.name === '');
  const c = await signIn();
  await call('signout', { cookie: c.jar, body: {} });
  check('sign-out ends that session only', (await call('me', { cookie: c.jar })).status === 401 && (await call('me', A)).status === 200);
  await db.prepare("UPDATE sessions SET created = datetime('now', '-91 days')").run();
  check('a session ends after 90 days', (await call('me', A)).status === 401);
  const d = await signIn(), D = { cookie: d.jar };
  for (let i = 0; i < 17; i++) await send(D, d.json.id, Array.from({ length: 60 }, (_, k) => row(T + 1000 + i * 60 + k)));
  check('at most 1000 results a day', await count('results') <= 1000 && (await send(D, d.json.id, Array.from({ length: 60 }, (_, k) => row(T + 9000 + k)))).status === 429, await count('results'));
  await db.prepare("INSERT INTO users (id, sub, seen) VALUES ('old', 'old', date('now', '-13 months'))").run();
  await db.prepare("INSERT INTO results VALUES ('old', 1, NULL, 'game', NULL, 1, 5, 'day', 'plane', NULL, NULL)").run();
  await db.prepare("INSERT INTO users (id, sub, seen) VALUES ('late', 'late', date('now', '-11 months'))").run();
  const dice = Math.random; Math.random = () => 0; await signIn(); Math.random = dice;
  check('unused for eleven months: stays', !!await db.prepare("SELECT 1 FROM users WHERE id = 'late'").first());
  await db.prepare("DELETE FROM users WHERE id = 'late'").run();
  check('unused for a year: gone', !await db.prepare("SELECT 1 FROM users WHERE id = 'old'").first() && !await db.prepare("SELECT 1 FROM results WHERE user = 'old'").first());
  check('deleting', (await call('delete', { ...D, body: {} })).status === 204);
  check('deletion leaves no rows', !await count('users') && !await count('sessions') && !await count('results'));
  check('results after the deletion refused', (await send(D, d.json.id, [row(T)])).status === 401);
} finally {
  await proxy.dispose();
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
