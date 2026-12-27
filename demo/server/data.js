// What happens to old data. Nothing is deleted because there is much of it: the owner gets a mail in time, and decides on the
// admin page (keep, download, clear). Only what the site promised its visitors goes by itself (info.html#privacy): visits after
// 90 days, table rows after 60. Of that a mail tells once a month, about a month ahead, so there is time to download
import { alert } from './alert.js';

export const MANY = 10000; // visits: from here the owner should decide
const TELL_AT = [8000, 10000, 15000, 20000, 30000, 40000, 50000, 60000, 70000, 80000];
export const DAYS = { visits: 90, scores: 60 };
export const NOISE = "(device = 'רובוט' OR (seconds < 10 AND n <= 2))"; // visits that are not counted on the admin page

// Clears the visits before a day. One row a day stays: how many came
export const clearVisits = (db, day) => db.batch([
  db.prepare(`INSERT INTO days SELECT date(first), count(*), count(DISTINCT visitor), sum(back = 0), sum(seconds) FROM visits WHERE first < ? AND NOT ${NOISE}
    GROUP BY 1 ON CONFLICT (day) DO UPDATE SET visits = coalesce(visits, 0) + excluded.visits, people = coalesce(people, 0) + excluded.people,
    newPeople = coalesce(newPeople, 0) + excluded.newPeople, seconds = coalesce(seconds, 0) + excluded.seconds`).bind(day),
  db.prepare('DELETE FROM batches WHERE created < ?').bind(day),
  db.prepare('DELETE FROM visits WHERE first < ?').bind(day),
]);

// What the coming month will delete
export const coming = (db) => db.prepare(`SELECT (SELECT count(*) FROM visits WHERE first < date('now', '-${DAYS.visits - 31} days')) AS visits,
  (SELECT count(*) FROM scores WHERE created < date('now', '-${DAYS.scores - 31} days')) AS scores,
  (SELECT count(*) FROM reports WHERE created < date('now', '-334 days')) AS reports,
  (SELECT count(*) FROM users WHERE seen < date('now', '-334 days')) AS users`).first();
export const words = (c) => [c.visits && `${c.visits} ביקורים (נמחקים בגיל ${DAYS.visits} יום)`, c.scores && `${c.scores} שורות בטבלאות התוצאות (נמחקות בגיל ${DAYS.scores} יום)`,
  c.reports && `${c.reports} פניות ודיווחים (נמחקים בגיל שנה)`, c.users && `${c.users} חשבונות שלא השתמשו בהם כמעט שנה`].filter(Boolean);

// Once a day, with its first visit
export async function daily(env, request) {
  const db = env.DB;
  if (await db.prepare("SELECT 1 AS ok FROM days WHERE day = date('now')").first()) return;
  const mine = await db.prepare("INSERT OR IGNORE INTO days (day) VALUES (date('now')) RETURNING day").first();
  if (!mine) return; // another visit of the same moment does it
  const tell = async (sign, subject, lines) => {
    if (!await db.prepare('SELECT 1 AS ok FROM mails WHERE sign = ?').bind(sign).first()) await alert(env, request, sign, subject, lines, 'אפשר להוריד את הנתונים בדף הניהול, תחת "מכסות".');
  };
  const { n } = await db.prepare('SELECT count(*) AS n FROM visits').first();
  const step = TELL_AT.findLast((x) => n >= x);
  if (step) await tell(`data-visits-${step}`, `נשמרו כבר ${n} ביקורים, צריך החלטה שלך`, [`במסד הנתונים יש ${n} ביקורים.`, `מ־${MANY} ומעלה כדאי להחליט: לשמור, להוריד לקובץ, או למחוק את הישנים.`, 'שום דבר לא נמחק בגלל הכמות עד שתחליט.']);
  const next = words(await coming(db));
  if (next.length) await tell(`data-${mine.day.slice(0, 7)}`, 'נתונים שיימחקו בחודש הקרוב', ['בחודש הקרוב יימחקו לפי מה שהובטח בדף הפרטיות:', ...next, '', 'אם חשוב לך לשמור משהו, זה הזמן להוריד.']);
  const { day } = await db.prepare(`SELECT date('now', '-${DAYS.visits} days') AS day`).first();
  await clearVisits(db, day);
  await db.batch([db.prepare(`DELETE FROM scores WHERE created < datetime('now', '-${DAYS.scores} days')`), db.prepare("DELETE FROM mails WHERE sent < datetime('now', '-7 days') AND sign NOT LIKE 'data-%'")]);
}
