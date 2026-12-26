// Saves a message from the "write to us" form, and sends the owner a mail about it (server/alert.js)
import { alert } from '../../server/alert.js';

const MAX_PER_DAY = 200; // far above real use; stops someone from filling the database. Houses are counted apart, so they never block a letter
const KINDS = ['bug', 'idea', 'access', 'house', 'other']; // house: a house that is not as in the photo, by one press
const cut = (value, length) => String(value ?? '').slice(0, length);

export async function onRequestPost({ request, env, waitUntil }) {
  if (Number(request.headers.get('content-length')) > 10000) return new Response(null, { status: 413 });
  const raw = await request.text();
  if (raw.length > 10000) return new Response(null, { status: 413 });
  let body;
  try { body = JSON.parse(raw); } catch { return new Response(null, { status: 400 }); }
  const text = cut(body?.text, 2000).trim();
  if (!text) return new Response(null, { status: 400 });
  if (body.site) return Response.json({ ok: true }); // a hidden field that only robots fill
  const { n } = await env.DB.prepare("SELECT count(*) AS n FROM reports WHERE created > datetime('now', '-1 day') AND (kind = 'house') = ?").bind(body.kind === 'house' ? 1 : 0).first();
  if (n >= MAX_PER_DAY) return new Response(null, { status: 429 });
  const info = body.info ?? {};
  await env.DB.batch([
    env.DB.prepare("DELETE FROM reports WHERE created < datetime('now', '-1 year')"),
    env.DB.prepare('INSERT INTO reports (kind, text, email, area, browser, screen) VALUES (?, ?, ?, ?, ?, ?)').bind(
      KINDS.includes(body.kind) ? body.kind : 'other', text, cut(body.email, 200), cut(info.area, 100), cut(info.browser, 600), cut(info.screen, 40)),
  ]);
  const KIND_NAMES = { bug: 'דיווח על תקלה', idea: 'רעיון', access: 'נגישות', other: 'פנייה' };
  const kind = KINDS.includes(body.kind) ? body.kind : 'other';
  if (kind === 'house') return Response.json({ ok: true }); // many of them: they wait on the admin page, without a mail
  waitUntil(alert(env, request, `r:${Date.now()}`, `${KIND_NAMES[kind]} מהאתר`, [text, '', body.email && `מייל: ${cut(body.email, 200)}`, `אזור: ${cut(info.area, 100)}`, `דפדפן: ${cut(info.browser, 600)}`, `מסך: ${cut(info.screen, 40)}`]));
  return Response.json({ ok: true });
}
