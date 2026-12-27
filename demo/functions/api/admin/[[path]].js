// The data of the admin page (admin.html). Only for the owner (server/access.js)
import { isOwner } from '../../../server/access.js';
import { alert } from '../../../server/alert.js';
import { NOISE, MANY, clearVisits, coming, words } from '../../../server/data.js';

const ESRI_TILES_PER_OPENING = 770; // measured: one area opened with its photo
const ESRI_FREE = 2000000; // a month, from the 16th
const json = (data) => Response.json(data, { headers: { 'Cache-Control': 'no-store' } });
const all = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;

// Left out unless asked for (all): robots, and visits of under ten seconds that did nothing but arrive (the visit and
// the area loading), mostly link checkers from abroad
async function stats(db, days, everything = false) {
  const since = `-${days} days`;
  const V = `FROM visits WHERE first > datetime('now', ?)${everything ? '' : ` AND NOT ${NOISE}`}`;
  const E = (kind) => `FROM events WHERE kind = '${kind}' AND created > datetime('now', ?)`;
  const group = (column) => all(db, `SELECT ${column} AS name, count(*) AS n, count(DISTINCT visitor) AS people ${V} GROUP BY 1 ORDER BY n DESC LIMIT 15`, since);
  const billing = new Date(); if (billing.getUTCDate() < 16) billing.setUTCMonth(billing.getUTCMonth() - 1); billing.setUTCDate(16);
  const [totals, byDay, sources, countries, browsers, systems, devices, gpus, funnel, modes, areas, daily, errors, cameras, blocked, slow,
    abuse, busy, scores, reports, recent, noise, openings, sizes, phones] = await Promise.all([
    db.prepare(`SELECT count(*) AS visits, count(DISTINCT visitor) AS people, sum(back = 0) AS newPeople,
      count(DISTINCT CASE WHEN back = 1 THEN visitor END) AS returningPeople, round(avg(seconds)) AS avgSeconds,
      sum(seconds) AS totalSeconds ${V}`).bind(since).first(),
    all(db, `SELECT date(first) AS day, count(*) AS visits, count(DISTINCT visitor) AS people, sum(back = 0) AS newPeople, round(avg(seconds)) AS avgSeconds ${V} GROUP BY 1
      UNION ALL SELECT day, visits, people, newPeople, round(1.0 * seconds / visits) FROM days WHERE visits > 0 AND day > date('now', ?1) AND day < (SELECT coalesce(min(date(first)), '9') FROM visits) ORDER BY 1`, since),
    group('source'), group('country'), group('browser'), group('os'), group('device'), group("coalesce(nullif(gpu, ''), 'לא ידוע')"),
    db.prepare(`SELECT (SELECT count(*) ${V}) AS visits,
      (SELECT count(DISTINCT session) ${E('ready')}) AS ready, (SELECT count(DISTINCT session) ${E('play')}) AS played,
      (SELECT count(DISTINCT session) ${E('target')}) AS target, (SELECT count(DISTINCT session) ${E('done')}) AS done`).bind(since, since, since, since, since).first(),
    all(db, `SELECT json_extract(data, '$.mode') AS mode, json_extract(data, '$.level') AS level, count(*) AS n, count(DISTINCT session) AS visits ${E('play')} GROUP BY 1, 2 ORDER BY n DESC`, since),
    all(db, `SELECT json_extract(data, '$.area') AS area, count(*) AS targets, sum(json_extract(data, '$.hit')) AS hits, round(avg(json_extract(data, '$.time')), 1) AS avgTime ${E('target')} GROUP BY 1 ORDER BY targets DESC`, since),
    all(db, `SELECT json_extract(data, '$.day') AS day, json_extract(data, '$.level') AS level, json_extract(data, '$.index') AS house, count(*) AS n,
      sum(json_extract(data, '$.hit')) AS hits, round(avg(json_extract(data, '$.time')), 1) AS avgTime ${E('target')} AND json_extract(data, '$.mode') = 'daily'
      GROUP BY 1, 2, 3 ORDER BY 1 DESC, 2, 3 LIMIT 300`, since),
    all(db, `SELECT json_extract(data, '$.message') AS message, json_extract(data, '$.source') AS source, count(*) AS n, count(DISTINCT session) AS visits,
      max(created) AS last, max(session) AS example ${E('error')} GROUP BY 1, 2 ORDER BY last DESC LIMIT 50`, since),
    all(db, `SELECT json_extract(data, '$.problem') AS problem, json_extract(data, '$.why') AS why, count(*) AS n, max(created) AS last, max(session) AS example ${E('camera')} GROUP BY 1, 2 ORDER BY last DESC LIMIT 30`, since),
    all(db, `SELECT json_extract(data, '$.why') AS why, json_extract(data, '$.title') AS title, count(*) AS n, max(created) AS last ${E('blocked')} GROUP BY 1, 2 ORDER BY n DESC`, since),
    all(db, `SELECT json_extract(data, '$.area') AS area, count(*) AS n ${E('slow')} GROUP BY 1 ORDER BY n DESC`, since),
    all(db, `SELECT created, json_extract(data, '$.why') AS why, json_extract(data, '$.name') AS name, json_extract(data, '$.player') AS player, json_extract(data, '$.net') AS net ${E('abuse')} ORDER BY created DESC LIMIT 50`, since),
    all(db, "SELECT net, count(*) AS visits, count(DISTINCT visitor) AS browsers, max(last) AS last FROM visits WHERE first > datetime('now', '-1 day') GROUP BY net HAVING visits >= 20 ORDER BY visits DESC LIMIT 20"),
    all(db, "SELECT week AS board, player, name, score, hits, round(seconds, 1) AS seconds, created FROM scores WHERE created > datetime('now', '-8 days') ORDER BY score DESC LIMIT 100"),
    all(db, 'SELECT id, created, kind, text, email, area, browser, screen FROM reports ORDER BY id DESC LIMIT 50'),
    all(db, `SELECT v.session, v.first, v.seconds, v.back, v.source, v.country, v.browser, v.os, v.device,
      v.n AS events, v.problems
      FROM visits v${everything ? '' : ` WHERE NOT ${NOISE}`} ORDER BY v.first DESC LIMIT 100`),
    db.prepare(`SELECT count(*) AS n FROM visits WHERE first > datetime('now', ?) AND ${NOISE}`).bind(since).first(),
    // The photo comes without our key (src/esri.js); only visits that had to move to the key count in the quota
    db.prepare(`SELECT count(*) AS n FROM events WHERE kind IN ('ready', 'area') AND created > ? AND session IN
      (SELECT session FROM events WHERE kind = 'error' AND json_extract(data, '$.source') = 'esri.js')`).bind(billing.toISOString().slice(0, 10)).first(),
    db.prepare('SELECT (SELECT count(*) FROM visits) AS visits, (SELECT coalesce(sum(n), 0) FROM visits) AS events, (SELECT count(*) FROM scores) AS scores, (SELECT count(*) FROM reports) AS reports, (SELECT date(min(first)) FROM visits) AS oldest').first(),
    all(db, `SELECT CASE kind WHEN 'phone' THEN 'connected' ELSE json_extract(data, '$.chose') END AS what, count(*) AS n
      FROM events WHERE kind IN ('phone', 'phoneOffer') AND created > datetime('now', ?) GROUP BY 1`, since),
  ]);
  const esri = { since: billing.toISOString().slice(0, 10), openings: openings.n, tiles: openings.n * ESRI_TILES_PER_OPENING, free: ESRI_FREE };
  const { meta } = await db.prepare('SELECT 1').run();
  const data = { many: MANY, soon: words(await coming(db)), megabytes: Math.round((meta.size_after ?? 0) / 1e5) / 10 };
  return { data, days, everything, noise: noise.n, totals, byDay, sources, countries, browsers, systems, devices, gpus, funnel, modes, areas, daily, errors, cameras, blocked, slow, abuse, busy, scores, reports, recent, esri, sizes, phones };
}

export async function onRequest({ request, env, params, waitUntil }) {
  if (!(await isOwner(request, env))) {
    // A wrong password: a pause, so that guessing takes years, and a mail to the owner once a day
    if (request.headers.get('Authorization')) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      waitUntil(alert(env, request, 'admin-password', 'ניסיון כניסה לעמוד הניהול עם סיסמה שגויה', [`רשת: ${request.cf?.country ?? ''}`]));
    }
    return new Response('סגור', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="admin", charset="UTF-8"' } });
  }
  // A change needs a header that another site cannot add, so a page elsewhere cannot use the owner's open session
  if (request.method !== 'GET' && request.headers.get('X-Admin') !== '1') return new Response(null, { status: 403 });
  const what = (params.path ?? []).join('/');
  const url = new URL(request.url);
  const db = env.DB;
  if (request.method === 'GET' && what === 'stats') return json(await stats(db, Math.min(90, Math.max(1, Number(url.searchParams.get('days')) || 30)), url.searchParams.get('all') === '1'));
  if (request.method === 'GET' && what === 'session') {
    const id = url.searchParams.get('id') ?? '';
    return json({ visit: await db.prepare('SELECT * FROM visits WHERE session = ?').bind(id).first(), events: await all(db, `SELECT created, kind, data FROM events WHERE session = ?1 AND created >= (SELECT first FROM visits WHERE session = ?1)
      AND created <= (SELECT datetime(last, '+1 minute') FROM visits WHERE session = ?1) ORDER BY id`, id) });
  }
  // The data in parts of a thousand rows, for the file that the page saves on the owner's computer
  if (request.method === 'GET' && what === 'export') {
    const table = { visits: 'visits', batches: 'batches', scores: 'scores', days: 'days' }[url.searchParams.get('table')];
    if (!table) return new Response(null, { status: 404 });
    const key = table === 'days' ? 'day' : 'rowid', after = url.searchParams.get('after') ?? '';
    const rows = await all(db, `SELECT ${key} AS "key", * FROM ${table} WHERE ${key} > ? ORDER BY ${key} LIMIT 1000`, key === 'day' ? after : Number(after) || 0);
    return json(rows);
  }
  if (request.method === 'POST' && what === 'clear-visits') {
    const { before } = await request.json();
    if (!/^\d{4}-\d\d-\d\d$/.test(before) || before > new Date().toISOString().slice(0, 10)) return new Response(null, { status: 400 });
    await clearVisits(db, before);
    return json({ ok: true });
  }
  if (request.method === 'POST' && what === 'delete-score') {
    const { board, player } = await request.json();
    const gone = await db.prepare('DELETE FROM scores WHERE week = ? AND player = ? RETURNING score').bind(String(board), String(player)).first();
    if (gone && String(board).startsWith('day-')) await db.prepare('UPDATE tally SET n = n - 1 WHERE board = ? AND step = cast(? AS INTEGER) / 50').bind(String(board).endsWith('/pro') ? 'all/pro' : 'all', gone.score).run();
    return json({ ok: true });
  }
  if (request.method === 'POST' && what === 'delete-report') {
    const { id } = await request.json();
    await db.prepare('DELETE FROM reports WHERE id = ?').bind(Number(id)).run();
    return json({ ok: true });
  }
  return new Response(null, { status: 404 });
}
