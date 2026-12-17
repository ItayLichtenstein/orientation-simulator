// The current aerial photo, through our own Esri account. The key is meant to be seen in the page: it only opens basemaps,
// and pay-as-you-go is off in the account, so at the end of the free monthly quota the photo stops and nothing is charged
export const ESRI_KEY = (import.meta.env.VITE_ESRI_KEY || '').trim();
export const ESRI_PHOTO = ESRI_KEY ?
  `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${ESRI_KEY}` :
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
window.esriKey = ESRI_KEY; // the 3D world in the frame takes it from here
