// A mail to the owner of the site when something breaks. Through Resend (free): RESEND_KEY and ALERT_TO are secrets of the
// Cloudflare project, so the address is not in the code. The same problem sends one mail a day, and no more than 30 a day in all
const PER_DAY = 30;

export async function alert(env, request, sign, subject, lines, end = 'אותה תקלה לא תישלח שוב במשך יממה.') {
  if (!env.RESEND_KEY || !env.ALERT_TO || !env.DB) return;
  const fresh = await env.DB.prepare(`INSERT INTO mails (sign) VALUES (?) ON CONFLICT (sign) DO UPDATE SET sent = datetime('now')
    WHERE mails.sent < datetime('now', '-1 day') RETURNING sign`).bind(String(sign).slice(0, 300)).first();
  if (!fresh) return;
  const { n } = await env.DB.prepare("SELECT count(*) AS n FROM mails WHERE sent > datetime('now', '-1 day')").first();
  if (n > PER_DAY) return;
  const admin = `${new URL(request.url).origin}/admin.html`;
  await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: 'סימולטור הזדהות <onboarding@resend.dev>', to: [env.ALERT_TO], subject: `סימולטור הזדהות: ${subject}`.slice(0, 150),
      text: [...lines.filter(Boolean), '', end, `כל הפרטים: ${admin}`].join('\n'),
    }),
  }).catch(() => {});
}
