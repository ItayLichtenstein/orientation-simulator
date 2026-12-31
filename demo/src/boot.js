// First code on the page: checks that the simulator can run here, and only then downloads it.
// Whatever goes wrong on the way gets a clear screen instead of an empty one.
import './style.css';
import { track, setGpu, trackError } from './track.js';
import { setupDialogs } from './dialogs.js';
import { setupReport } from './report.js';
import { openStart } from './start.js';
import { today } from './daily-progress.js';
import { setupAccount } from './account.js';
import { openWorldEarly } from './world.js';

// The same files from two servers. The hash makes sure that nobody changed them on the way
const CDNS = ['https://cdn.jsdelivr.net/npm/', 'https://unpkg.com/'];
const CESIUM = 'cesium@1.148.1/Build/Cesium/Cesium.js';
const HASHES = {
  [CESIUM]: 'NjnfFmgGsZtIySUfjWCAj8vyIDsmBcVTfQir26MMRe9pYb7nAJQbnclZdJ0QaMSp',
  'leaflet@1.9.4/dist/leaflet.js': 'cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH',
  'leaflet@1.9.4/dist/leaflet.css': 'sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H',
};
const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
if (import.meta.env.DEV || qs.has('dev')) document.body.classList.add('dev');
for (const el of document.querySelectorAll('.simDate')) el.textContent = today();

function block(title, text, ...actions) {
  track('blocked', { why: block.why ?? 'other', title });
  $('start').hidden = true;
  $('blocked').hidden = false;
  document.querySelector('#blocked h1').textContent = title;
  document.querySelector('#blocked p').textContent = text;
  document.querySelector('#blocked .actions').replaceChildren(...actions.map(([label, action], i) => {
    const button = document.createElement('button');
    button.textContent = label;
    if (!i) button.className = 'primary';
    button.addEventListener('click', () => action(button));
    return button;
  }));
}
const reload = ['ניסיון נוסף', () => location.reload()];
const report = ['דיווח על תקלה', () => $('report').showModal()];

const loadFrom = (server, file) => new Promise((resolve, reject) => {
  const isStyle = file.endsWith('.css');
  const el = document.createElement(isStyle ? 'link' : 'script');
  if (isStyle) el.rel = 'stylesheet';
  el.crossOrigin = 'anonymous';
  if (HASHES[file]) el.integrity = `sha384-${HASHES[file]}`;
  el.onload = resolve;
  el.onerror = () => { el.remove(); reject(new Error(`load ${server}${file}`)); };
  el[isStyle ? 'href' : 'src'] = server + file;
  document.head.append(el);
});
const load = (file) => loadFrom(CDNS[0], file).catch(() => loadFrom(CDNS[1], file));

// Whoever blocks cookies has no storage at all, and even looking at it is an error. Then choices last until the page closes
function keepStorageSafe() {
  for (const name of ['localStorage', 'sessionStorage']) {
    try { window[name].setItem('simulator-test', '1'); window[name].removeItem('simulator-test'); } catch {
      const kept = new Map();
      Object.defineProperty(window, name, { value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) } });
    }
  }
}

async function run() {
  keepStorageSafe();
  setupDialogs();
  setupReport();
  setupAccount();
  if (qs.has('report')) document.getElementById('report').showModal();
  const small = matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 700;
  if (small && !qs.has('play')) {
    block.why = 'phone';
    const url = location.origin;
    block('צריך מחשב בשביל זה', 'המפה והמצלמה צריכות מסך גדול, זו לצד זו. שלחו לעצמכם את הקישור ופתחו אותו במחשב. את הטלפון אפשר לחבר אחר כך כסטיק.',
      ['שליחת הקישור למחשב', async (button) => {
        if (navigator.share) return navigator.share({ title: 'סימולטור הזדהות', url }).catch(() => {});
        await navigator.clipboard.writeText(url);
        button.textContent = 'הקישור הועתק';
      }]);
    return;
  }
  const test = document.createElement('canvas').getContext('webgl2');
  const enough = test && test.getParameter(test.MAX_DRAW_BUFFERS) >= 6 && test.getExtension('EXT_color_buffer_float'); // what the engine draws with
  const card = test?.getParameter(test.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? test.RENDERER) ?? '';
  setGpu(card);
  test?.getExtension('WEBGL_lose_context')?.loseContext(); // give it back at once, the browser has only a few
  if (!enough) {
    block.why = 'no-3d';
    block('הדפדפן לא מצליח להציג תלת־ממד', 'סגרו את הדפדפן לגמרי ופתחו אותו מחדש. אם זה לא עוזר, ודאו שהוא מעודכן ושהאצת החומרה פעילה בהגדרות שלו.', reload, report);
    return;
  }
  if (/swiftshader|llvmpipe|software|basic render/i.test(card) && !qs.has('slow')) {
    block.why = 'no-gpu';
    block('כרטיס המסך לא בשימוש', 'הדפדפן מצייר עכשיו בלי כרטיס המסך, ולכן הסימולטור יהיה איטי מאוד. בהגדרות הדפדפן חפשו "האצת חומרה", הפעילו אותה ופתחו את הדפדפן מחדש.',
      reload, ['להמשיך בכל זאת', () => { location.search = '?slow'; }], report);
    return;
  }
  const { areas, area } = openStart($('start'), { startMode: $('startMode'), play: qs.has('play') });
  // The 3D world starts now, before the code of the game is here: main.js finds it already on its way
  if (!qs.has('cam')) openWorldEarly($('cesium'), (areas[qs.get('t') ?? area] ?? areas[0])?.world);
  try {
    // Cesium is large and only the other camera sources need it: main.js asks for it when one is chosen
    let cesium = null;
    globalThis.loadCesium = () => (cesium ??= Promise.all([load('cesium@1.148.1/Build/Cesium/Widgets/widgets.css').catch(() => {}), load(CESIUM)]).catch((e) => { cesium = null; throw e; }));
    globalThis.simulatorLibraries = Promise.all(Object.keys(HASHES).filter((f) => f !== CESIUM).map(load));
    await Promise.all([globalThis.simulatorLibraries, import('./main.js')]);
  } catch (error) {
    console.error(error);
    trackError(`load: ${error?.message ?? error}`);
    block.why = navigator.onLine ? 'load' : 'offline';
    if (navigator.onLine) block('הסימולטור לא נטען', 'משהו השתבש בדרך. בדרך כלל ניסיון נוסף פותר את זה.', reload, report);
    else block('אין חיבור לאינטרנט', 'התחברו לרשת ונסו שוב.', reload);
  }
}
run();
