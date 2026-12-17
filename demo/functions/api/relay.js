// The phone and the computer meet here when they cannot talk directly (relay/worker.js). Only with a code that is in use
export async function onRequestGet({ request, env }) {
  if (request.headers.get('Upgrade') !== 'websocket') return new Response(null, { status: 426 });
  const code = new URL(request.url).searchParams.get('code') ?? '';
  const row = await env.DB.prepare("SELECT 1 AS ok FROM links WHERE code = ? AND created > datetime('now', '-10 minutes')").bind(code).first();
  if (!row) return new Response(null, { status: 404 });
  return env.RELAY.get(env.RELAY.idFromName(code)).fetch(request);
}
