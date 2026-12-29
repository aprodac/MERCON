/** A month typed in a sheet's heading ("RENTAL DETAILS OF MAY 2026") follows the trips on it. */
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const TYPED = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)([\s\-,.'’]+)(20\d{2})\b/gi;

/** `from` and `to` are "2026-06". Written in the same style: case, short or full name, separator. */
export function retitleMonth(text: string, from: string, to: string): string {
  return text.replace(TYPED, (_w, month: string, gap: string) => {
    // "May" is both the short and the full name
    const full = month.length > 4 || /^(may|june|july)$/i.test(month);
    const name = (ym: string) => {
      const n = MONTHS[Number(ym.slice(5)) - 1];
      const word = full ? n : n.slice(0, 3);
      return month === month.toUpperCase() ? word.toUpperCase() : month === month.toLowerCase() ? word : word[0].toUpperCase() + word.slice(1);
    };
    const [y1, y2] = [from.slice(0, 4), to.slice(0, 4)];
    if (from === to) return `${name(from)}${gap}${y1}`;
    return y1 === y2 ? `${name(from)} - ${name(to)}${gap}${y2}` : `${name(from)}${gap}${y1} - ${name(to)}${gap}${y2}`;
  });
}
