// Checks an ID token of "Sign in with Google" (developers.google.com/identity/gsi/web/guides/verify-google-id-token)
const KEYS = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
let kept = { keys: [], until: 0, asked: 0 };

// Google changes its keys from time to time and says in max-age how long they hold. A key we do not know asks again, at most once a minute
async function keyOf(kid) {
  const now = Date.now();
  let jwk = now < kept.until && kept.keys.find((k) => k.kid === kid);
  if (!jwk && (now >= kept.until || now - kept.asked > 60000)) {
    const response = await fetch(KEYS);
    if (!response.ok) throw new Error('google keys');
    const age = Number(/max-age=(\d+)/.exec(response.headers.get('Cache-Control') ?? '')?.[1] ?? 0);
    kept = { keys: (await response.json()).keys, until: now + age * 1000, asked: now };
    jwk = kept.keys.find((k) => k.kid === kid);
  }
  return jwk && jwk.kty === 'RSA' ? crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']) : null;
}
const bytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const json = (text) => JSON.parse(new TextDecoder().decode(bytes(text)));

// What the token says, or null when anything in it is wrong. Fails with an error only when Google's keys cannot be read
export async function verify(token, clientId, nonce) {
  if (!clientId || !nonce || typeof token !== 'string' || token.length > 5000) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let head, body, signature;
  try { head = json(parts[0]); body = json(parts[1]); signature = bytes(parts[2]); } catch { return null; }
  if (head?.alg !== 'RS256' || typeof head.kid !== 'string') return null;
  const key = await keyOf(head.kid);
  if (!key || !(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`)))) return null;
  if (body?.aud !== clientId || !ISSUERS.includes(body.iss) || !(body.exp > Date.now() / 1000) || body.nonce !== nonce) return null;
  return typeof body.sub === 'string' && body.sub && body.sub.length <= 255 ? body : null;
}
