// Lets the computer and the phone find each other. The computer leaves an offer and gets a code (shown as a QR), the
// phone reads the offer and leaves an answer. Everything is deleted after ten minutes
const MAX_BYTES = 20000;
const MAX_OPEN = 5000;
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const isDescription = (d, type) => d?.type === type && typeof d.sdp === 'string' && d.sdp.startsWith('v=0');

export async function onRequestPost({ request, env }) {
  const raw = await request.text();
  if (raw.length > MAX_BYTES) return new Response(null, { status: 413 });
  let body;
  try { body = JSON.parse(raw) ?? {}; } catch { return new Response(null, { status: 400 }); }
  if (isDescription(body.offer, 'offer')) {
    // Rows are in the order of their time, so only the old ones are read, and the first and last say how many are open
    await env.DB.prepare("DELETE FROM links WHERE rowid < coalesce((SELECT rowid FROM links WHERE created >= datetime('now', '-10 minutes') ORDER BY rowid LIMIT 1), 9e15)").run();
    const { n } = await env.DB.prepare('SELECT coalesce((SELECT max(rowid) FROM links) - (SELECT min(rowid) FROM links) + 1, 0) AS n').first();
    if (n >= MAX_OPEN) return new Response(null, { status: 429 });
    const code = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => LETTERS[b % LETTERS.length]).join('');
    await env.DB.prepare('INSERT INTO links (code, offer) VALUES (?, ?)').bind(code, JSON.stringify({ type: 'offer', sdp: body.offer.sdp })).run();
    return Response.json({ code });
  }
  if (isDescription(body.answer, 'answer')) {
    // Only the first phone gets in
    const { meta } = await env.DB.prepare("UPDATE links SET answer = ? WHERE code = ? AND answer IS NULL AND created > datetime('now', '-10 minutes')")
      .bind(JSON.stringify({ type: 'answer', sdp: body.answer.sdp }), String(body.code)).run();
    return meta.changes ? Response.json({ ok: true }) : new Response(null, { status: 409 });
  }
  return new Response(null, { status: 400 });
}

export async function onRequestGet({ request, env }) {
  const params = new URL(request.url).searchParams;
  const want = params.get('want') === 'answer' ? 'answer' : 'offer';
  const row = await env.DB.prepare("SELECT offer, answer FROM links WHERE code = ? AND created > datetime('now', '-10 minutes')").bind(params.get('code') ?? '').first();
  if (!row || (want === 'offer' && row.answer)) return Response.json({}, { status: 404 });
  return Response.json({ [want]: JSON.parse(row[want]) }, { headers: { 'Cache-Control': 'no-store' } });
}
