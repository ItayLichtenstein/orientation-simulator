// The table of the week or of the day, in the summary of a game. A funny name is ready, so nobody has to stop and write one
const STORE = 'simulator-player';
const NOUNS = ['הנווט', 'הטייס', 'המפעיל', 'הקברניט', 'הפקח', 'התצפיתן', 'הצנחן', 'הצלף', 'הדאון', 'הרחפן', 'המסוק', 'הלוויין', 'הנץ', 'הבז', 'העיט', 'השחף', 'הינשוף', 'העטלף'];
const ADJECTIVES = ['המהיר', 'הנוצץ', 'המנומנם', 'החד', 'המרחף', 'הסקרן', 'הזריז', 'המסתורי', 'האגדי', 'הנחוש', 'הקריר', 'התרמי', 'החמקמק', 'המקצועי', 'המעופף', 'הטורבו', 'השקט', 'המדויק', 'העל־קולי'];
const pick = (list) => list[Math.floor(Math.random() * list.length)];
export const funnyName = () => `${pick(NOUNS)} ${pick(ADJECTIVES)} ${10 + Math.floor(Math.random() * 90)}`;

export const LEVELS = { regular: 'רגילה', pro: 'מקצועית' };

let me = {};
try { me = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* first game */ }
me.player ??= crypto.randomUUID();
if (!me.name || /^(הפלאפל|השניצל|הפינגווין|הקקטוס|היתוש|הפלמינגו|הבייגלה|הצב|השכן|הבלש|האוגר|המלפפון|התוכי) \S+ \d\d$/.test(me.name)) me.name = funnyName(); // also names from an older list
const keep = () => localStorage.setItem(STORE, JSON.stringify(me));

async function send(body) {
  const response = await fetch('/api/scores', { method: 'POST', body: JSON.stringify({ ...me, ...body }) });
  if (!response.ok) throw Object.assign(new Error('scores'), { status: response.status });
  return response.json();
}

// results: null = only show the table
export function showScores(box, { results, region, mode, level, day }) {
  const board = { mode, level, day };
  const daily = mode === 'daily';
  box.innerHTML = `<h3>${daily ? 'הטבלה של היום' : 'הטבלה של השבוע'}, רמה ${LEVELS[level]}</h3>
    <form class="nick"><input aria-label="השם שלכם בטבלה" maxlength="24" autocomplete="off" /><button type="button" class="dice">שם אחר</button><button hidden>שמירה</button></form>
    <p class="hint" role="status">טוען…</p><ol></ol>`;
  const form = box.querySelector('form'), input = box.querySelector('input'), note = box.querySelector('.hint'), list = box.querySelector('ol');
  const saveButton = form.lastElementChild;
  input.value = me.name;
  const draw = ({ top, mine, past }) => {
    list.replaceChildren(...top.map((row) => {
      const li = document.createElement('li');
      const name = document.createElement('span'), score = document.createElement('b');
      name.textContent = row.name;
      score.textContent = row.score.toLocaleString();
      li.append(name, score);
      li.classList.toggle('me', !!row.me);
      return li;
    }));
    const alone = top.every((row) => row.me);
    note.textContent = [
      mine ? `אתם במקום ${mine.place}, עם ${mine.score.toLocaleString()} נקודות${daily ? '' : ' במשחק הכי טוב שלכם השבוע'}.` : results ? 'צריך לפגוע לפחות בבית אחד כדי להיכנס לטבלה.' : '',
      // Few players in the first days: an empty table invites, and the days before give a comparison
      alone ? (mine ? 'אתם הראשונים כאן. שלחו לחברים, ונראה מי יעקוף אתכם.' : `עוד אף אחד לא שיחק ${daily ? 'היום' : 'השבוע'}. אפשר להיות הראשונים.`) : '',
      past ? `התוצאה שלכם טובה מ־${past.better}% מכל מי ששיחק את האתגר היומי ברמה הזו.` : '',
    ].filter(Boolean).join(' ');
  };
  const failed = (e) => { note.textContent = e.status === 422 ? 'השם הזה לא מתאים. נסו אחר.' : 'הטבלה לא זמינה כרגע. התוצאה שלכם נשמרה בדפדפן.'; };
  const rename = async (name) => {
    const old = me.name;
    me.name = name;
    try { draw(await send(board)); keep(); saveButton.hidden = true; } catch (e) { if (e.status === 422) me.name = old; failed(e); }
  };
  input.addEventListener('input', () => { saveButton.hidden = input.value.trim() === me.name; });
  input.addEventListener('keydown', (e) => e.stopPropagation()); // the keys of the game rest while writing
  form.addEventListener('submit', (e) => { e.preventDefault(); if (input.value.trim().length > 1) rename(input.value.trim()); input.blur(); });
  box.querySelector('.dice').addEventListener('click', () => { input.value = funnyName(); rename(input.value); });
  keep();
  send(results ? { ...board, results: results.map(({ hit, time }) => ({ hit, time })), region } : board).then(draw, failed);
}
