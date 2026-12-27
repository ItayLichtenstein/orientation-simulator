// What one player costs the database, and whether the tables are right, on a local D1 of wrangler. Nothing leaves this computer.
// WRANGLER=<node_modules that holds wrangler> node tools/server-check.mjs [another demo folder, to compare]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEMO = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..')), MODULES = path.resolve(process.env.WRANGLER ?? 'node_modules');
const { getPlatformProxy } = createRequire(path.join(MODULES, 'x.js'))('wrangler');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'server-'));
for (const f of ['functions', 'server', 'migrations']) fs.cpSync(path.join(DEMO, f), path.join(dir, f), { recursive: true });
fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
const config = path.join(dir, 'wrangler.json');
fs.writeFileSync(config, JSON.stringify({ name: 'check', compatibility_date: '2026-12-01', d1_databases: [{ binding: 'DB', database_name: 'check', database_id: 'check', migrations_dir: 'migrations' }] }));
process.env.WRANGLER_SEND_METRICS = 'false';
const made = spawnSync(path.join(MODULES, '.bin/wrangler'), ['d1', 'migrations', 'apply', 'check', '--local', '--config', config], { cwd: dir, encoding: 'utf8', env: { ...process.env, CI: '1' } });
if (made.status) throw new Error(made.stdout + made.stderr);
const proxy = await getPlatformProxy({ configPath: config, persist: { path: path.join(dir, '.wrangler/state/v3') } });
const db = proxy.env.DB;
const load = (f) => import(pathToFileURL(path.join(dir, 'functions/api', f)));
const scores = await load('scores.js'), t = await load('t.js'), admin = await load('admin/[[path]].js');
const BETTER = fs.existsSync(path.join(DEMO, 'migrations/0006_tally.sql'));

const cost = { read: 0, wrote: 0, calls: 0 };
const add = ({ meta }) => { cost.read += meta.rows_read; cost.wrote += meta.rows_written; };
const wrap = (s) => ({ raw: s, bind: (...a) => wrap(s.bind(...a)), all: async () => { const r = await s.all(); add(r); return r; }, run: async () => { const r = await s.run(); add(r); return r; }, first: async () => { const r = await s.all(); add(r); return r.results[0] ?? null; } });
const DB = { prepare: (q) => wrap(db.prepare(q)), batch: async (l) => { const r = await db.batch(l.map((s) => s.raw)); r.forEach(add); return r; } };
const later = [];
const post = async (api, body) => { cost.calls++; const r = await api.onRequestPost({ request: new Request('https://site.test/api', { method: 'POST', body: JSON.stringify(body), headers: { 'User-Agent': 'Chrome/1 Windows' } }), env: { DB }, waitUntil: (p) => later.push(p) }); await Promise.all(later.splice(0)); return r; };
const reset = () => Object.assign(cost, { read: 0, wrote: 0, calls: 0 });
const day = (back = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() - back * 864e5));
const week = (() => { const d = new Date(); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d.toISOString().slice(0, 10); })();
const game = (hits, time) => Array.from({ length: 5 }, (_, i) => ({ hit: i < hits, time }));
const id = (i) => `player-${String(i).padStart(12, '0')}`;
const play = (i, mode) => post(scores, { player: id(i), name: 'בדיקה', mode, level: 'regular', day: day(), region: 'tlv', results: game(1 + (i * 7) % 5, 5 + (i * 13) % 60) });
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${more}`); };
const one = (sql, ...a) => db.prepare(sql).bind(...a).first();

try {
  // ---------- the tables are right ----------
  const answers = [];
  for (let i = 0; i < 60; i++) { answers.push(await (await play(i, 'daily')).json()); await play(i, 'game'); }
  let wrong = 0;
  for (let i = 0; i < 60; i++) for (const mode of ['daily', 'game']) {
    const { mine } = await (await post(scores, { player: id(i), name: 'בדיקה', mode, level: 'regular', day: day() })).json();
    const board = mode === 'daily' ? `day-${day()}` : week;
    const { n } = await one('SELECT count(*) + 1 AS n FROM scores WHERE week = ? AND score > ?', board, mine.score);
    if (n !== mine.place) wrong++;
  }
  check('the place of 120 results is the same as counting all the rows', !wrong, `${wrong} wrong`);
  check('compared with whoever played before', answers.at(-1).past?.players === 60);
  await post(scores, { player: id(3), name: 'בדיקה', mode: 'game', level: 'regular', region: 'tlv', results: game(5, 2) });
  if (BETTER) {
    const same = async () => (await db.prepare('SELECT (SELECT count(*) FROM (SELECT week, score / 50, count(*) FROM scores GROUP BY 1, 2 EXCEPT SELECT board, step, n FROM tally)) + (SELECT count(*) FROM (SELECT board, step, n FROM tally WHERE n <> 0 AND board NOT LIKE \'all%\' EXCEPT SELECT week, score / 50, count(*) FROM scores GROUP BY 1, 2)) AS n').first()).n === 0;
    check('the sums are right after a better game', await same());
    await db.batch([...Array(30)].map((_, i) => db.prepare("INSERT INTO scores VALUES ('day-2026-01-05', ?, 'ישן', ?, 3, 9, 'tlv', datetime('now', '-3 days'))").bind(id(i), 100 + i * 60)));
    const all = (await one("SELECT sum(n) AS n FROM tally WHERE board = 'all'")).n;
    await post(scores, { player: id(1), name: 'בדיקה', mode: 'daily', level: 'pro', day: day(), region: 'tlv', results: game(3, 9) }); // a new table opens
    const left = await db.prepare("SELECT score FROM scores WHERE week = 'day-2026-01-05' ORDER BY score DESC").all();
    check('a table that is over keeps its ten best', left.results.length === 10 && left.results[9].score === 100 + 20 * 60);
    check('the tables of today stay whole', (await one('SELECT count(*) AS n FROM scores WHERE week = ?', `day-${day()}`)).n === 60);
    check('clearing does not touch the comparison with everyone', (await one("SELECT sum(n) AS n FROM tally WHERE board = 'all'")).n === all, all);
    check('the sums are right after clearing', (await one("SELECT count(*) AS n FROM tally WHERE board = 'day-2026-01-05'")).n === 0);
    // ---------- visits ----------
    await db.batch([
      db.prepare("WITH RECURSIVE c(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM c WHERE i < 14999) INSERT INTO visits (session, visitor, back, first, last, seconds, device, n) SELECT 'old-' || i, 'v' || (i % 9000), i % 2, datetime('now', '-' || (i / 1000 + 1) || ' days'), datetime('now', '-' || (i / 1000 + 1) || ' days'), 100, 'מחשב', 5 FROM c"),
      db.prepare("INSERT INTO batches (session, created, items) SELECT session, first, '[{\"kind\":\"play\"}]' FROM visits"), db.prepare('DELETE FROM days')]);
    await post(t, { session: 'session-of-today', visitor: 'visitor-of-today', seconds: 60, events: [{ kind: 'visit', data: {} }] });
    const kept = (await one('SELECT count(*) AS n FROM visits')).n, sums = (await one('SELECT sum(visits) AS n FROM days')).n;
    check('about ten thousand visits stay in detail, the others as one row a day', kept >= 9000 && kept <= 10001 && kept + sums === 15001, `${kept} + ${sums}`);
    check('their events went with them', (await one('SELECT count(*) AS n FROM batches WHERE session NOT IN (SELECT session FROM visits)')).n === 0);
  }

  // ---------- the cost, a month after the launch ----------
  const table = [];
  for (const P of [100, 400, 1600, 5000]) {
    await db.batch([...(BETTER ? [db.prepare('DELETE FROM tally')] : []), db.prepare('DELETE FROM scores'), db.prepare('DELETE FROM visits'), db.prepare('DELETE FROM batches')]);
    if (BETTER) await db.prepare('DELETE FROM tally').run();
    const fill = (board, n, back) => db.prepare(`WITH RECURSIVE c(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM c WHERE i < ${n - 1}) INSERT INTO scores SELECT ?, 'fill-' || i, 'x', abs(random()) % 4900 + 50, 3, 20, 'tlv', datetime('now', ?) FROM c`).bind(board, `-${back} days`).run();
    await fill(`day-${day()}`, Math.round(P / 2), 0); // the middle of the day
    await fill(week, Math.round(P * 3.5), 1); // the middle of the week
    if (BETTER) { await fill('day-2026-01-06', P, 5); await db.batch([db.prepare("UPDATE tally SET n = n * 30 WHERE board = 'all'"), db.prepare("DELETE FROM tally WHERE board LIKE 'day-2026-01%'")]); }
    else for (let i = 1; i <= 30; i++) await fill(`day-${day(i)}`, P, i);
    reset();
    const N = 20;
    for (let i = 0; i < N; i++) {
      const who = { session: `session-${P}-${i}`, visitor: `visitor-${P}-${i}` };
      await post(t, { ...who, seconds: 2, events: [{ kind: 'visit', data: {} }] });
      await play(1000 + i, 'game'); await play(1000 + i, 'daily');
      for (let k = 0; k < 3; k++) await post(t, { ...who, seconds: 300, events: Array(12).fill({ kind: 'target', data: { hit: true, time: 9 } }) });
    }
    const read = cost.read / N, wrote = cost.wrote / N;
    table.push({ 'players a day': P, read: Math.round(read), wrote: Math.round(wrote * 10) / 10, 'most by reading': Math.round(5e6 / read), 'most by writing': Math.round(1e5 / wrote) });
  }
  console.table(table);
  console.log(failed ? `${failed} FAILED` : 'ALL OK');
} finally { await proxy.dispose(); fs.rmSync(dir, { recursive: true, force: true }); }
process.exit(failed ? 1 : 0);
