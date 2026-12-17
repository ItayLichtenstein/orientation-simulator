// The long way between the phone and the computer, for when they cannot talk directly (another network, or a Wi-Fi that
// keeps its devices apart). A room for every code, two sides in it, and each message goes to the other side.
// Nothing is stored. Reached only through functions/api/relay.js, which checks the code
import { DurableObject } from 'cloudflare:workers';

const OTHER = { phone: 'computer', computer: 'phone' };
const MAX_MS = 3 * 60 * 60 * 1000;

export class Room extends DurableObject {
  async fetch(request) {
    const side = new URL(request.url).searchParams.get('side');
    if (!OTHER[side]) return new Response(null, { status: 400 });
    for (const old of this.ctx.getWebSockets(side)) old.close(1000, 'replaced');
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [side]);
    const others = this.ctx.getWebSockets(OTHER[side]);
    if (others.length) for (const ws of [server, ...others]) ws.send('{"there":1}');
    await this.ctx.storage.setAlarm(Date.now() + MAX_MS);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > 300) return;
    for (const other of this.ctx.getWebSockets(OTHER[this.ctx.getTags(ws)[0]])) other.send(message);
  }

  webSocketClose(ws) { try { ws.close(); } catch { /* closed already */ } }

  async alarm() {
    for (const ws of this.ctx.getWebSockets()) ws.close(1000, 'late');
    await this.ctx.storage.deleteAll();
  }
}

export default { fetch: () => new Response(null, { status: 404 }) };
