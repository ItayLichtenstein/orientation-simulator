// The current aerial photo. It is asked without a key first, as omap.org.il does, so it costs nothing of our monthly
// quota. Our own Esri account key is the spare: used only if Esri stops answering without it, and then until the browser
// is closed. The key is meant to be seen in the page: it only opens basemaps, and pay-as-you-go is off in the account,
// so at the end of the free monthly quota the photo stops and nothing is charged
export const ESRI_KEY = (import.meta.env.VITE_ESRI_KEY || '').trim();
const KEYLESS = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const KEYED = `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${ESRI_KEY}`;
let keyed = false;
try { keyed = sessionStorage.getItem('esriKeyed') === '1'; } catch {}
const listeners = [];
export const esriKeyed = () => !!ESRI_KEY && keyed;
export const esriPhoto = () => (esriKeyed() ? KEYED : KEYLESS);
// Moves to the key; true if this changed something
export const useEsriKey = () => {
  if (!ESRI_KEY || keyed) return false;
  keyed = true;
  try { sessionStorage.setItem('esriKeyed', '1'); } catch {}
  listeners.forEach((f) => f());
  return true;
};
export const onEsriKey = (f) => listeners.push(f);
// The 3D world in the frame takes these from here
Object.assign(window, { esriKey: ESRI_KEY, esriKeyed, useEsriKey });
