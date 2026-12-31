/**
 * A ruled table on the company's letterhead, laid out like the company's own statement of account
 * (owner, 31 Dec: "MLS-Imile SOA NOV-2026"): header and footer artwork on every page, a row with the
 * company name, a row with the title, bold column headings, then the lines. Used for the statement
 * of account and for every report or list saved as a PDF.
 */
import PDFDocument from 'pdfkit';
import { MUTED, dashDay, letterheadKit, num, type LetterheadCompany } from './letterheadKit';

export type CellValue = string | number | null;

export interface TablePdfColumn {
  label: string;
  /** money: two decimals, (1.00) for minus. number: as it is. text and date print the string. */
  kind?: 'text' | 'money' | 'number' | 'date';
  align?: 'left' | 'center' | 'right';
}

export interface TablePdfRow {
  cells: CellValue[];
  /** section: a shaded heading row. total: bold. strong: bold, as credit notes on the statement. */
  style?: 'section' | 'total' | 'strong';
  /** The first cell covers this many columns, centred. */
  span?: number;
}

export interface TablePdfInput {
  title: string;
  /** Under the title: the period, the filters, … */
  subtitle?: string | null;
  columns: TablePdfColumn[];
  rows: TablePdfRow[];
  orientation?: 'portrait' | 'landscape';
  /** The company stamp under the last row. */
  stamp?: boolean;
  company: LetterheadCompany;
  timezone: string;
}

const PAD = 3.5;

function cellText(v: CellValue | undefined, kind: TablePdfColumn['kind']): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v !== 'number') return v;
  if (kind === 'money') {
    if (Math.abs(v) < 0.005) return '-';
    return v < 0 ? `(${num(-v)})` : num(v);
  }
  return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/** Writes the PDF to `out` and ends it. Long tables give other requests a turn between pages. */
export async function renderTablePdf(input: TablePdfInput, out: NodeJS.WritableStream) {
  const { columns, rows } = input;
  const layout = input.orientation ?? (columns.length > 7 ? 'landscape' : 'portrait');
  const doc = new PDFDocument({ size: 'A4', layout, margin: 0, bufferPages: true, info: { Title: input.title, Author: input.company.nameEn } });
  doc.pipe(out);
  const kit = letterheadKit(doc, input.company);
  const { line, wrap, textWidth, rule, drawRules } = kit;

  const W = doc.page.width;
  const H = doc.page.height;
  const L = 17;
  const R = W - 17;
  const avail = R - L;
  const bottom = H - kit.footerH() - 12;

  const texts = rows.map((r) => (r.style === 'section' ? [cellText(r.cells[0], 'text')] : columns.map((c, i) => cellText(r.cells[i], c.kind))));
  const numeric = (c: TablePdfColumn) => c.kind === 'money' || c.kind === 'number';

  /* Widths: as wide as the content asks. Too wide, the widest columns give way and wrap; then smaller type. */
  const sample = texts.map((t, i) => ({ t, r: rows[i] })).filter(({ r }) => r.style !== 'section').slice(0, 400);
  let size = 8.4;
  let widths: number[] = [];
  for (;;) {
    const pad = PAD * 2 + 1;
    const natural = columns.map((c, i) => {
      const words = Math.max(...c.label.split(/\s+/).map((w) => textWidth(w, size, true)));
      const label = Math.max(words, textWidth(c.label, size, true) / 2);
      return pad + Math.max(label, 14, ...sample.map(({ t, r }) => (r.span && i < r.span ? 0 : textWidth(t[i], size, Boolean(r.style)))));
    });
    // What a column cannot go under: its longest word, or the whole figure
    const least = columns.map((c, i) => {
      const cells = numeric(c) || c.kind === 'date' ? sample.map(({ t, r }) => (r.span && i < r.span ? '' : t[i])) : sample.flatMap(({ t, r }) => (r.span && i < r.span ? [] : t[i].split(/\s+/)));
      return pad + Math.min(numeric(c) ? 200 : 90, Math.max(10, ...c.label.split(/\s+/).map((w) => textWidth(w, size, true)), ...cells.map((w) => textWidth(w, size, true))));
    });
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
    if (sum(natural) <= avail) {
      // Spare room goes to every column in proportion
      widths = natural.map((w) => (w * avail) / sum(natural));
      break;
    }
    if (sum(least) <= avail || size <= 5) {
      const wants = natural.map((w, i) => Math.max(0, w - least[i]));
      const spare = Math.max(0, avail - sum(least));
      // Even shares first, so one very long column does not starve the others
      const give = wants.map(() => 0);
      let left = spare;
      for (let round = 0; round < 12 && left > 0.5; round++) {
        const open = wants.map((w, i) => w - give[i] > 0.1);
        const n = open.filter(Boolean).length;
        if (!n) break;
        const share = left / n;
        wants.forEach((w, i) => { if (open[i]) { const g = Math.min(share, w - give[i]); give[i] += g; left -= g; } });
      }
      const raw = least.map((w, i) => w + give[i]);
      widths = raw.map((w) => (w * avail) / sum(raw));
      break;
    }
    size -= 0.4;
  }
  const xs: number[] = [];
  widths.reduce((x, w) => { xs.push(x); return x + w; }, L);

  const LH = size * 1.32;
  const MIN_ROW = Math.max(14.4, LH + 5);
  const linesFor = (text: string, w: number, bold: boolean, max = 8) => {
    const all = wrap(text, w - PAD * 2, size, bold);
    return all.length > max ? [...all.slice(0, max - 1), `${all[max - 1]}…`] : all;
  };
  const put = (lines: string[], x: number, w: number, y: number, h: number, bold: boolean, align: 'left' | 'center' | 'right') => {
    const first = y + (h - lines.length * LH) / 2 + LH * 0.76;
    lines.forEach((t, k) => { if (t) line(t, x + PAD, first + k * LH, size, { bold, width: w - PAD * 2 + 0.5, align }); });
  };

  const heads = columns.map((c, i) => linesFor(c.label, widths[i], true, 4));
  const headH = Math.max(MIN_ROW, Math.max(...heads.map((h) => h.length)) * LH + 5);
  const bar = (text: string, y: number, bold: boolean, s = 9) => {
    line(text, L + PAD, y + 10.2, s, { bold, width: avail - PAD * 2, align: 'center' });
    rule(L, y, R, y); rule(L, y, L, y + 14.4); rule(R, y, R, y + 14.4);
    return y + 14.4;
  };
  const headRow = (y: number) => {
    doc.save().rect(L, y, avail, headH).fill('#F3F3F3').restore();
    heads.forEach((h, i) => put(h, xs[i], widths[i], y, headH, true, 'center'));
    rule(L, y, R, y); rule(L, y + headH, R, y + headH);
    [...xs, R].forEach((x) => rule(x, y, x, y + headH));
    return y + headH;
  };

  let pages = 1;
  const startPage = (first: boolean) => {
    if (!first) { doc.addPage({ size: 'A4', layout, margin: 0 }); pages++; }
    kit.header();
    kit.footer();
    let y = first ? kit.headerH + 14 : kit.headerH + 4;
    if (first) {
      y = bar(input.company.nameEn, y, true);
      y = bar(input.title, y, true);
      if (input.subtitle) for (const t of wrap(input.subtitle, avail - PAD * 2, 8).slice(0, 3)) y = bar(t, y, false, 8);
    }
    return headRow(y);
  };

  let y = startPage(true);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const bold = Boolean(r.style);
    const section = r.style === 'section';
    const span = section ? columns.length : Math.min(columns.length, Math.max(1, r.span ?? 1));
    const spanW = widths.slice(0, span).reduce((a, w) => a + w, 0);
    const cells = section ? [linesFor(texts[i][0], spanW, true)] : columns.map((_, c) => (c > 0 && c < span ? [] : linesFor(texts[i][c], c === 0 ? spanW : widths[c], bold)));
    const h = Math.max(MIN_ROW, Math.max(...cells.map((c) => c.length)) * LH + 5);
    // A heading is never the last thing on a page
    if (y + h + (section ? MIN_ROW * 2 : 0) > bottom) {
      drawRules();
      if (pages % 10 === 0) await new Promise<void>((next) => setImmediate(next));
      y = startPage(false);
    }
    if (section) doc.save().rect(L, y, avail, h).fill('#FBE9E4').restore();
    cells.forEach((t, c) => {
      if (!section && c > 0 && c < span) return;
      const col = columns[c];
      const align = section ? 'left' : c === 0 && span > 1 ? 'center' : col.align ?? (numeric(col) ? 'right' : col.kind === 'date' ? 'center' : 'left');
      put(t, xs[c], c === 0 ? spanW : widths[c], y, h, bold, align);
    });
    rule(L, y + h, R, y + h);
    rule(L, y, L, y + h); rule(R, y, R, y + h);
    if (!section) for (let c = span; c < columns.length; c++) rule(xs[c], y, xs[c], y + h);
    y += h;
  }
  if (!rows.length) { line('Nothing to show', L, y + 18, 9, { color: MUTED, width: avail, align: 'center' }); y += 28; }
  drawRules();

  const stamp = input.stamp ? kit.stamp() : null;
  if (stamp) {
    const side = Math.min(114, bottom - y - 12);
    if (side >= 70) doc.image(stamp, W * 0.42 - side / 2, y + 10, { fit: [side, side], align: 'center', valign: 'center' });
    else { doc.addPage({ size: 'A4', layout, margin: 0 }); pages++; kit.header(); kit.footer(); doc.image(stamp, W * 0.42 - 57, kit.headerH + 24, { fit: [114, 114], align: 'center', valign: 'center' }); }
  }

  for (let p = 0; p < pages; p++) {
    doc.switchToPage(p);
    line(`Printed ${dashDay(new Date(), input.timezone)}`, L, bottom + 9, 7, { color: MUTED });
    line(`Page ${p + 1} of ${pages}`, L, bottom + 9, 7, { color: MUTED, width: avail, align: 'right' });
  }
  doc.end();
}
