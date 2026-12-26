// Is this nickname one we do not show? Everyone sees the tables (functions/api/scores.js), so clear curses stay out.
// Compared without spaces, dashes and vowel points, with final letters as plain ones, with letters that repeat
// ("fuuuck") and with digits that stand for letters ("sh1t"). Ordinary words that only contain a curse are fine
// ("מאזין", "אחראי", "Shitrit"): most of the list has to be a whole word, or a few short pieces that make one
const INSIDE = `שרמוט בןזונה בןזונות בנזונה מניאק מנייאק קוקסינל כוסאמק כוסאמכ כוסעמק כוסאבוק כוסאחותכ קוסאמק זדיינ פדופיל היטלר מוותל
  fuck bitch nigger nigga faggot asshole cocksuck motherfuk blowjob sharmut sharmoot kusemak kusemek cusemak koosemak hitler http www`;
// Also with a letter in front: ה, ו, ב, ל, כ, ש
const WORDS = `זונה זונות זונת זונתי חרא חארה נאצי נאצים נאצית נאציות כוסית כוסיות שמוק שמוקים זובי סקס אונס פורנו פורנוגרפיה
  כושי כושים כושית ניגר ניגרים מפגר מפגרת מפגרים פאק פאקינג`;
const ALONE = `זין בזין לזין עלהזין שמזין לזיין מזיין מזיינת מזיינים אזיין יזיין תזיין נזיין זיינתי תזדין מזדין להזדין מאונן לאונן אוננות
  כוסאמא כוסאומו כוסאומכ חתיכתחרא לאנוס
  shit shits shitty shithead shithole bullshit fuk fck fcuk whore whores slut sluts cunt cunts dickhead cock cocks penis vagina pussy porn porno
  pornhub nazi nazis neonazi fag fags rape rapist cum retard retarded bastard wanker twat dildo anal boobs tits ass benzona zonah`;

const FINAL = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };
const DIGITS = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' };
const plain = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[ךםןףץ]/g, (c) => FINAL[c]);
// A letter may repeat. Two of י or ו are another spelling and often another word (זיין is a name), so there only three and up
const any = (list) => plain(list).trim().split(/\s+/).map((word) => [...word].map((c) => (/[יו]/.test(c) ? `${c}(?:${c}{2,})?` : `${c}+`)).join('')).join('|');
const inside = new RegExp(any(INSIDE));
const starts = new RegExp(`^(?:${any(INSIDE)})`);
const whole = new RegExp(`^(?:[הובלכש]?(?:${any(WORDS)})|${any(ALONE)})$`);

export function badName(name) {
  const text = plain(String(name ?? ''));
  // Digits as letters, and digits as a space
  return [text.replace(/[013457]/g, (c) => DIGITS[c]), text.replace(/\d/g, ' ')].some((version) => {
    const pieces = version.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    return pieces.some((piece, i) => {
      if (inside.test(piece)) return true;
      let joined = '';
      return pieces.slice(i).some((next) => { joined += next; return whole.test(joined) || starts.test(joined); });
    });
  });
}
