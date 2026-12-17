// A code of the network the request came from. It changes every day and the address cannot be read back from it,
// so it only tells that the same network sent many requests today
export async function netOf(request) {
  const address = request.headers.get('CF-Connecting-IP') ?? '';
  const day = new Date().toISOString().slice(0, 10);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${day}/orientation/${address}`)));
  return [...bytes.slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
