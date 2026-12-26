// "Write to us": a short form that is saved by functions/api/report.js
import { onOpen } from './dialogs.js';
import { track } from './track.js';

let details = () => ''; // what the simulator knows about the graphics card
export const setReportDetails = (read) => { details = read; };

export function setupReport() {
  const dialog = document.getElementById('report');
  const form = dialog.querySelector('form');
  const sent = dialog.querySelector('.sent');
  const error = dialog.querySelector('.formError');
  const button = form.querySelector('button');

  onOpen('report', () => { dialog.querySelector('.markHouse').hidden = !document.getElementById('start').hidden; form.hidden = false; sent.hidden = true; error.hidden = true; });
  dialog.querySelector('.closeSent').addEventListener('click', () => dialog.close());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    button.disabled = true;
    button.textContent = 'שולח…';
    error.hidden = true;
    const info = {
      area: document.getElementById('areaName').textContent,
      browser: `${navigator.userAgent} | ${details()}`,
      screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`,
    };
    try {
      const response = await fetch('/api/report', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...Object.fromEntries(new FormData(form)), info }),
      });
      if (!response.ok) throw new Error(response.status);
      track('report', { kind: new FormData(form).get('kind') });
      form.reset();
      form.hidden = dialog.querySelector('.markHouse').hidden = true;
      sent.hidden = false;
    } catch {
      error.textContent = navigator.onLine ? 'השליחה לא הצליחה. מה שכתבתם נשאר כאן, נסו שוב בעוד רגע.' : 'אין חיבור לאינטרנט. מה שכתבתם נשאר כאן.';
      error.hidden = false;
    }
    button.disabled = false;
    button.textContent = 'שליחה';
  });
}
