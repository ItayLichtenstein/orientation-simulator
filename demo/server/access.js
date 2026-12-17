// Only the owner opens the admin page. Cloudflare Access asks for a code sent by mail, and then sends a signed token with
// every request. Here the token is checked again, so the data stays closed even if the Access rule is changed by mistake.
// ACCESS_TEAM (the team name) and ACCESS_AUD (the application tag) are settings of the Cloudflare project.
// Without them nothing opens, except on the computer of the developer (ADMIN_LOCAL in .dev.vars)
let keys = null;
const decode = (part) => Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// Or, without Cloudflare Access: a password (ADMIN_PASSWORD, a secret of the Cloudflare project that only the owner typed).
// The browser asks for it in its own window; any user name goes
const digest = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
async function rightPassword(request, env) {
  const password = env.ADMIN_PASSWORD ?? '';
  const auth = request.headers.get('Authorization') ?? '';
  if (password.length < 12 || !auth.startsWith('Basic ')) return false;
  let given = '';
  try { given = new TextDecoder().decode(Uint8Array.from(atob(auth.slice(6)), (c) => c.charCodeAt(0))).replace(/^[^:]*:/, ''); } catch { return false; }
  const [a, b] = await Promise.all([digest(given), digest(password)]);
  return a.every((x, i) => x === b[i]); // the same time for any wrong password
}

export async function isOwner(request, env) {
  if (env.ADMIN_LOCAL === '1' && new URL(request.url).hostname === 'localhost') return true;
  if (await rightPassword(request, env)) return true;
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD) return false;
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return false;
  try {
    const [head, body, signature] = token.split('.');
    const header = JSON.parse(new TextDecoder().decode(decode(head)));
    const claims = JSON.parse(new TextDecoder().decode(decode(body)));
    const issuer = `https://${env.ACCESS_TEAM}.cloudflareaccess.com`;
    if (claims.iss !== issuer || ![claims.aud].flat().includes(env.ACCESS_AUD) || !(claims.exp * 1000 > Date.now())) return false;
    if (!keys || !keys.some((k) => k.kid === header.kid)) keys = (await (await fetch(`${issuer}/cdn-cgi/access/certs`)).json()).keys;
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk || header.alg !== 'RS256') return false;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decode(signature), new TextEncoder().encode(`${head}.${body}`));
  } catch {
    return false;
  }
}
