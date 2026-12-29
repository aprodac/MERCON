import { parseSheetDataRows, colNumberToLetter } from './xmlRowSplice';

/**
 * Results for the simple formulas customers' sheets use (VAT = amount × 15%, a SUM under a column).
 * Excel works them out itself, but a phone preview, a mail preview or Excel's Protected View shows
 * the stored result, which would be empty. A formula with anything else in it is left for Excel.
 */
const A1 = /^\$?([A-Z]{1,3})\$?(\d+)$/;
const colOf = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);

class Unsupported extends Error {}

/** Evaluates + - * / %, brackets, cell references and SUM; null when the formula uses anything else. */
export function evaluateFormula(formula: string, valueAt: (ref: string) => number | null): number | null {
  const tokens = formula.toUpperCase().match(/SUM(?=\s*\()|\$?[A-Z]{1,3}\$?\d+|\d+(?:\.\d+)?|[-+*/%(),:]|\S/g) ?? [];
  let i = 0;
  const cell = (ref: string) => {
    const m = A1.exec(ref);
    if (!m) throw new Unsupported();
    return `${m[1]}${m[2]}`;
  };
  const expect = (t: string) => { if (tokens[i++] !== t) throw new Unsupported(); };
  const sum = (): number => {
    expect('(');
    let total = 0;
    do {
      if (tokens[i + 1] === ':') {
        const a = A1.exec(tokens[i]), b = A1.exec(tokens[i + 2] ?? '');
        if (!a || !b) throw new Unsupported();
        i += 3;
        for (let r = +a[2]; r <= +b[2]; r++) for (let c = colOf(a[1]); c <= colOf(b[1]); c++) total += valueAt(`${colNumberToLetter(c)}${r}`) ?? 0;
      } else total += expr();
    } while (tokens[i] === ',' && ++i);
    expect(')');
    return total;
  };
  const atom = (): number => {
    const t = tokens[i++];
    if (t === undefined) throw new Unsupported();
    let v: number;
    if (t === '+') return atom();
    if (t === '-') return -atom();
    if (t === '(') { v = expr(); expect(')'); }
    else if (t === 'SUM') v = sum();
    else if (/^\d/.test(t)) v = Number(t);
    else v = valueAt(cell(t)) ?? 0;
    while (tokens[i] === '%') { i++; v /= 100; }
    return v;
  };
  const term = (): number => {
    let v = atom();
    while (tokens[i] === '*' || tokens[i] === '/') v = tokens[i++] === '*' ? v * atom() : v / atom();
    return v;
  };
  function expr(): number {
    let v = term();
    while (tokens[i] === '+' || tokens[i] === '-') v = tokens[i++] === '+' ? v + term() : v - term();
    return v;
  }
  try {
    const v = expr();
    return i === tokens.length && Number.isFinite(v) ? Math.round(v * 1e8) / 1e8 : null;
  } catch (err) {
    if (err instanceof Unsupported) return null;
    throw err;
  }
}

/** Adds the result to every formula cell that has none. */
export function fillFormulaValues(sheetDataXml: string): string {
  const cells = new Map<string, string>();
  for (const row of parseSheetDataRows(sheetDataXml)) for (const c of row.cells) cells.set(c.ref, c.xml);
  const known = new Map<string, number | null>();
  const busy = new Set<string>();
  const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const own = (xml: string) => (/<v>/.test(xml) ? null : /<f>([^<]+)<\/f>/.exec(xml)?.[1] ?? null);
  const valueAt = (ref: string): number | null => {
    if (known.has(ref)) return known.get(ref)!;
    if (busy.has(ref)) throw new Unsupported(); // a circular reference is Excel's to report
    const xml = cells.get(ref);
    if (!xml) return null;
    let v: number | null = null;
    const formula = own(xml);
    if (formula) {
      busy.add(ref);
      v = evaluateFormula(unescape(formula), valueAt);
      busy.delete(ref);
      if (v === null) throw new Unsupported(); // a total over it can't be worked out either
    } else if (/<f\b/.test(xml) && !/<v>/.test(xml)) throw new Unsupported();
    else if (!/\bt="(?:s|str|inlineStr|b|e)"/.test(xml.slice(0, xml.indexOf('>') + 1))) {
      const n = /<v>([^<]*)<\/v>/.exec(xml);
      v = n ? Number(n[1]) : null;
    }
    known.set(ref, v);
    return v;
  };
  return sheetDataXml.replace(/<c\b[^>]*\br="([A-Z]+\d+)"[^>]*><f>[^<]+<\/f><\/c>/g, (xml, ref) => {
    let v: number | null = null;
    try { v = valueAt(ref); } catch (err) { if (!(err instanceof Unsupported)) throw err; busy.clear(); }
    return v === null ? xml : xml.replace('</f></c>', `</f><v>${v}</v></c>`);
  });
}
