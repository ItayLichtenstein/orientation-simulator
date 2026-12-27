// Counts what happens on the site, for the admin page (src/track.js sends it, admin.html reads it). A batch of events at a time.
// No names and no addresses (info.html#privacy). Old rows go after 90 days, and sooner when there are many (clear, below)
import { alert } from '../../server/alert.js';
import { netOf } from '../../server/net.js';

const KINDS = new Set(['visit', 'ready', 'area', 'play', 'target', 'done', 'error', 'camera', 'blocked', 'slow', 'phone', 'phoneOffer', 'share', 'report', 'fps']);
const MAX_PER_SESSION = 600; // events; a real visit is far below
const id = (v) => (typeof v === 'string' && /^[\w-]{8,40}$/.test(v) ? v : null);
const cut = (v, n) => (v == null ? null : String(v).slice(0, n));
// What the game sends with an event (the calls of track() in src/), and nothing else: a field of another name or type is left out
const FLAGS = ['hit', 'returning'];
const NUMBERS = ['area', 'seconds', 'time', 'distance', 'index', 'hits', 'score', 'restart'];
const TEXTS = { mode: 20, level: 20, day: 10, chose: 20, how: 20, kind: 20, source: 200, screen: 30, gpu: 120, title: 200, problem: 100, why: 300, message: 300, stack: 1200, page: 200 };
function clean(data) {
  if (data === null || typeof data !== 'object') return null;
  const kept = Object.entries(data).flatMap(([name, v]) => {
    if (FLAGS.includes(name)) return typeof v === 'boolean' ? [[name, v]] : [];
    if (NUMBERS.includes(name)) return Number.isFinite(v) ? [[name, v]] : [];
    return Object.hasOwn(TEXTS, name) && typeof v === 'string' ? [[name, v.slice(0, TEXTS[name])]] : [];
  });
  return kept.length ? Object.fromEntries(kept) : null;
}

// The details of the last visits only, so that visits without an account never take the room of the accounts and the owner's
// page stays light. Of the days before them one row stays: how many came. Runs once a day, with its first visit
const KEEP = 10000; // visits
async function clear(db) {
  if (await db.prepare("SELECT 1 AS ok FROM days WHERE day = date('now')").first()) return;
  await db.prepare("INSERT OR IGNORE INTO days (day) VALUES (date('now'))").run();
  const full = await db.prepare('SELECT date(first) AS day FROM visits ORDER BY first DESC LIMIT 1 OFFSET ?').bind(KEEP).first();
  const { day } = await db.prepare("SELECT max(date('now', '-90 days'), min(coalesce(date(?, '+1 day'), ''), date('now', '-1 day'))) AS day").bind(full?.day ?? null).first();
  await db.batch([
    db.prepare(`INSERT INTO days SELECT date(first), count(*), count(DISTINCT visitor), sum(back = 0), sum(seconds) FROM visits
      WHERE first < ? AND NOT (device = 'רובוט' OR (seconds < 10 AND n <= 2)) GROUP BY 1 ON CONFLICT (day) DO UPDATE SET
      visits = coalesce(visits, 0) + excluded.visits, people = coalesce(people, 0) + excluded.people, newPeople = coalesce(newPeople, 0) + excluded.newPeople, seconds = coalesce(seconds, 0) + excluded.seconds`).bind(day),
    db.prepare('DELETE FROM batches WHERE created < ?').bind(day),
    db.prepare('DELETE FROM visits WHERE first < ?').bind(day),
    db.prepare("DELETE FROM mails WHERE sent < datetime('now', '-7 days')"),
  ]);
}

function device(ua) {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /SamsungBrowser/.test(ua) ? 'Samsung'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'אחר';
  const os = /Windows/.test(ua) ? 'Windows' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'Mac' : /Android/.test(ua) ? 'Android'
    : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'אחר';
  const kind = /bot|crawl|spider|headless/i.test(ua) ? 'רובוט' : /Mobi|iPhone|Android(?!.*Tablet)/.test(ua) ? 'טלפון' : /iPad|Tablet/.test(ua) ? 'טאבלט' : 'מחשב';
  return { browser, os, kind };
}

export async function onRequestPost({ request, env, waitUntil }) {
  const raw = await request.text();
  if (raw.length > 30000) return new Response(null, { status: 413 });
  let body;
  try { body = JSON.parse(raw); } catch { return new Response(null, { status: 400 }); }
  const session = id(body?.session), visitor = id(body?.visitor);
  if (!session || !visitor || !Array.isArray(body.events)) return new Response(null, { status: 400 });
  const events = body.events.filter((e) => KINDS.has(e?.kind)).slice(0, 60).map((e) => ({ kind: e.kind, data: clean(e.data) }));
  const seconds = Math.max(0, Math.min(86400, Math.round(Number(body.seconds) || 0)));
  const db = env.DB;
  const statements = [];

  const visit = events.find((e) => e.kind === 'visit');
  if (visit) {
    const d = visit.data ?? {};
    const ua = request.headers.get('User-Agent') ?? '';
    const { browser, os, kind } = device(ua);
    statements.push(db.prepare(`INSERT OR IGNORE INTO visits (session, visitor, back, source, country, browser, os, device, screen, gpu, net)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(session, visitor, d.returning ? 1 : 0, cut(d.source, 80), cut(request.cf?.country, 4),
      browser, os, kind, cut(d.screen, 30), cut(d.gpu, 120), await netOf(request)));
  }
  const known = visit ? { n: 0 } : await db.prepare('SELECT n FROM visits WHERE session = ?').bind(session).first();
  if (!known) return new Response(null, { status: 204 }); // events without a visit are not kept
  // All the events of this batch in one row (migrations/0004_batches.sql): the free quota counts rows written
  const items = events.slice(0, Math.max(0, MAX_PER_SESSION - known.n));
  const problems = items.filter((e) => ['error', 'camera', 'blocked'].includes(e.kind)).length;
  if (items.length) statements.push(db.prepare('INSERT INTO batches (session, items) VALUES (?, ?)').bind(session, JSON.stringify(items)));
  statements.push(db.prepare("UPDATE visits SET last = datetime('now'), seconds = max(seconds, ?), n = n + ?, problems = problems + ? WHERE session = ?")
    .bind(seconds, items.length, problems, session));
  await db.batch(statements);
  if (visit) waitUntil(clear(db));

  // A mail for what breaks: one a day for each problem
  const where = visit ? null : await db.prepare('SELECT browser, os, device, gpu, country FROM visits WHERE session = ?').bind(session).first();
  const who = (w) => w && `${w.browser} ב־${w.os}, ${w.device}, ${w.country ?? ''}${w.gpu ? `, כרטיס מסך: ${w.gpu}` : ''}`;
  const machine = who(where) ?? who({ ...device(request.headers.get('User-Agent') ?? ''), country: request.cf?.country, gpu: visit?.data?.gpu });
  // A Linux machine whose graphics card is software (SwiftShader, llvmpipe) is a robot or a server, not a person:
  // its 'no-gpu' block is kept like any other, but nobody is told by mail
  const robot = /^Linux$/.test(where?.os ?? device(request.headers.get('User-Agent') ?? '').os)
    && /swiftshader|llvmpipe/i.test(where?.gpu ?? visit?.data?.gpu ?? '');
  for (const e of items) {
    const d = e.data ?? {};
    if (e.kind === 'error') waitUntil(alert(env, request, `e:${cut(d.message, 200)}:${cut(d.source, 80)}`, 'שגיאה באתר', [`שגיאה: ${cut(d.message, 300)}`, d.source && `איפה: ${cut(d.source, 200)}`, d.stack && `\n${cut(d.stack, 1200)}`, `\nמחשב: ${machine}`]));
    if (e.kind === 'camera') waitUntil(alert(env, request, `c:${cut(d.problem, 40)}`, 'תמונת המצלמה נפלה', [`מה קרה: ${cut(d.problem, 100)}`, d.why && `סיבה: ${cut(d.why, 300)}`, `אזור: ${cut(d.area, 80) ?? ''}`, `מחשב: ${machine}`]));
    // a phone is told to come back on a computer: not a fault, so no mail
    if (e.kind === 'blocked' && !['phone', 'offline'].includes(d.why) && !(d.why === 'no-gpu' && robot)) waitUntil(alert(env, request, `b:${cut(d.why, 40)}`, 'משתמש לא הצליח להיכנס', [`מה ראה: ${cut(d.title, 100)}`, `מחשב: ${machine}`]));
  }
  return new Response(null, { status: 204 });
}
