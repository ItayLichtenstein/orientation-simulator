// Shared by both sides of the phone link (phone.js on the computer, stick.js on the phone)
export const ICE = { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] };

// All the routes to this device, or as many as were found in two seconds
export const describe = (peer) => new Promise((resolve) => {
  const finish = () => resolve(peer.localDescription);
  if (peer.iceGatheringState === 'complete') return finish();
  peer.addEventListener('icegatheringstatechange', () => { if (peer.iceGatheringState === 'complete') finish(); });
  setTimeout(finish, 2000);
});
