/**
 * The company's letterhead for every PDF the API makes (tax invoice, credit note, statement of
 * account, vouchers, reports): the header and footer artwork, the embedded fonts, and text helpers
 * that set English and Arabic on a baseline. Company details come from `companyLetterhead`.
 */
import fs from 'fs';
import path from 'path';
import { getUploadDir } from '../middlewares/upload';
import type { LetterheadCompany } from '../utils/merconLetterhead';

export type { LetterheadCompany };

export const ORANGE = '#F26B4F';
export const INK = '#111111';
export const MUTED = '#555555';
export const LINE = '#222222';

const FONT_DIRS = [path.resolve(__dirname, '../../assets/fonts'), path.resolve(process.cwd(), 'assets/fonts')];
export function fontFile(name: string): string | null {
  for (const d of FONT_DIRS) {
    const f = path.join(d, name);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

/** MERCON's own letterhead and stamp, shipped with the API (assets/letterhead). */
export const BUNDLED = 'bundled:';
/** An uploaded image (`/uploads/x.png`) or a bundled one as a local file, or null. */
export function localImage(url: string | null): string | null {
  if (!url) return null;
  if (url.startsWith(BUNDLED)) return FONT_DIRS.map((d) => path.join(d, '../letterhead', path.basename(url.slice(BUNDLED.length)))).find((f) => fs.existsSync(f)) ?? null;
  const m = /\/uploads\/(?:s\/\d+\/[A-Za-z0-9_-]+\/)?([A-Za-z0-9._~ -]+)$/.exec(url.split('?')[0]);
  if (!m) return null;
  for (const dir of [getUploadDir(), path.resolve(process.cwd(), 'uploads')]) {
    const f = path.join(dir, m[1]);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

export const num = (v: number, digits = 2) => v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** The day of `d` in `tz`: { y: '2026', m: '07', d: '27' }. */
export function dayParts(d: Date, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { y: p.year, m: p.month, d: p.day };
}
/** 01-06-2026. A string is already the day itself (YYYY-MM-DD). */
export const dashDay = (d: Date | string, tz: string) => { if (typeof d === 'string') return d.split('-').reverse().join('-'); const p = dayParts(d, tz); return `${p.d}-${p.m}-${p.y}`; };

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
export const hasArabic = (s: string) => ARABIC.test(s);

export interface TextOpts { bold?: boolean; width?: number; align?: 'left' | 'right' | 'center'; color?: string }

/** Fonts, text and letterhead for one PDF document. Page sizes are read from the page being drawn. */
export function letterheadKit(doc: PDFKit.PDFDocument, company: LetterheadCompany) {
  const accent = company.color || ORANGE;
  const ar = fontFile('NotoSansArabic_400Regular.ttf');
  const arBold = fontFile('NotoSansArabic_700Bold.ttf');
  if (ar) doc.registerFont('ar', ar);
  if (arBold) doc.registerFont('ar-bold', arBold);
  const hasAr = Boolean(ar && arBold);
  // The English font is embedded too, so the download, the screen and the print are the same page.
  const latin = fontFile('LiberationSans-Regular.ttf');
  const latinBold = fontFile('LiberationSans-Bold.ttf');
  const EN = latin ? 'en' : 'Helvetica';
  const EN_BOLD = latinBold ? 'en-bold' : 'Helvetica-Bold';
  if (latin) doc.registerFont('en', latin);
  if (latinBold) doc.registerFont('en-bold', latinBold);

  const landscape = () => doc.page.width > doc.page.height;

  /** Arabic text on the baseline `y`, one word at a time from the right (pdfkit shapes each word but drops the spaces between them). `x` is the right edge for 'right', left edge for 'left', centre for 'center'. */
  const arText = (text: string, x: number, y: number, size: number, opts: { bold?: boolean; align?: 'left' | 'right' | 'center'; color?: string } = {}) => {
    if (!hasAr || !text.trim()) return 0;
    doc.font(opts.bold ? 'ar-bold' : 'ar').fontSize(size).fillColor(opts.color ?? INK);
    const words = text.trim().split(/\s+/);
    const space = doc.widthOfString(' ') * 1.1;
    const widths = words.map((w) => doc.widthOfString(w));
    const total = widths.reduce((a, b) => a + b, 0) + space * (words.length - 1);
    let right = opts.align === 'left' ? x + total : opts.align === 'center' ? x + total / 2 : x;
    words.forEach((w, i) => {
      right -= widths[i];
      doc.text(w, right, y, { lineBreak: false, baseline: 'alphabetic' });
      right -= space;
    });
    return total;
  };
  /** Top-left positioned English text that may wrap in `width`. */
  const en = (text: string, x: number, y: number, size: number, opts: TextOpts = {}) => {
    doc.font(opts.bold ? EN_BOLD : EN).fontSize(size).fillColor(opts.color ?? INK)
      .text(text, x, y, { width: opts.width, align: opts.align ?? 'left', lineBreak: Boolean(opts.width) });
  };

  const useWordFont = (word: string, size: number, bold?: boolean) => {
    const a = hasAr && hasArabic(word);
    // Noto Arabic is drawn slightly smaller so both scripts look the same height
    return doc.font(a ? (bold ? 'ar-bold' : 'ar') : bold ? EN_BOLD : EN).fontSize(a ? size * 0.92 : size);
  };
  const wordWidth = (word: string, size: number, bold?: boolean) => useWordFont(word, size, bold).widthOfString(word);
  const spaceWidth = (size: number) => doc.font(EN).fontSize(size).widthOfString(' ');
  /** Width of one line in either script. */
  const textWidth = (text: string, size: number, bold?: boolean) => {
    if (!hasArabic(text)) return doc.font(bold ? EN_BOLD : EN).fontSize(size).widthOfString(text);
    const words = text.trim().split(/\s+/);
    return words.reduce((a, w) => a + wordWidth(w, size, bold), 0) + spaceWidth(size) * (words.length - 1);
  };
  /** Words in the order they appear from the left: Arabic runs read from the right. */
  const visualOrder = (text: string) => {
    const words = text.trim().split(/\s+/);
    const rtl = hasArabic(words.find((w) => /\p{L}/u.test(w)) ?? '');
    const runs: { ar: boolean; words: string[] }[] = [];
    for (const w of words) {
      const a = /\p{L}/u.test(w) ? hasArabic(w) : runs.length ? runs[runs.length - 1].ar : rtl;
      if (runs.length && runs[runs.length - 1].ar === a) runs[runs.length - 1].words.push(w);
      else runs.push({ ar: a, words: [w] });
    }
    return (rtl ? runs.reverse() : runs).flatMap((r) => (r.ar ? r.words.reverse() : r.words));
  };

  /** One line on the baseline `y`, English or Arabic, shrunk (to 6pt) to fit `width`. `x` is the left edge of the width. */
  const line = (text: string, x: number, y: number, size: number, opts: TextOpts = {}) => {
    let w = textWidth(text, size, opts.bold);
    if (opts.width) while (size > 6 && w > opts.width) w = textWidth(text, (size -= 0.25), opts.bold);
    let left = !opts.width || !opts.align || opts.align === 'left' ? x : opts.align === 'right' ? x + opts.width - w : x + (opts.width - w) / 2;
    if (!hasArabic(text)) {
      doc.font(opts.bold ? EN_BOLD : EN).fontSize(size).fillColor(opts.color ?? INK).text(text, left, y, { lineBreak: false, baseline: 'alphabetic' });
      return w;
    }
    const space = spaceWidth(size);
    for (const word of visualOrder(text)) {
      const ww = wordWidth(word, size, opts.bold);
      useWordFont(word, size, opts.bold).fillColor(opts.color ?? INK).text(word, left, y, { lineBreak: false, baseline: 'alphabetic' });
      left += ww + space;
    }
    return w;
  };

  /** `text` broken into lines that fit `width`; a word longer than the width is cut. */
  const wrap = (text: string, width: number, size: number, bold?: boolean): string[] => {
    const out: string[] = [];
    for (const para of text.split(/\r?\n/)) {
      if (textWidth(para, size, bold) <= width) { out.push(para.trim()); continue; }
      let cur = '';
      for (let word of para.trim().split(/\s+/)) {
        const next = cur ? `${cur} ${word}` : word;
        if (textWidth(next, size, bold) <= width) { cur = next; continue; }
        if (cur) out.push(cur);
        while (word.length > 1 && (word.length * size > width * 20 || textWidth(word, size, bold) > width)) {
          // The longest piece that fits, found by halving. No character is narrower than a fifth of the type size
          let n = 1;
          let hi = Math.min(word.length - 1, Math.ceil((width * 5) / size));
          while (n < hi) {
            const mid = Math.ceil((n + hi) / 2);
            if (textWidth(word.slice(0, mid), size, bold) <= width) n = mid;
            else hi = mid - 1;
          }
          out.push(word.slice(0, n));
          word = word.slice(n);
        }
        cur = word;
      }
      if (cur) out.push(cur);
    }
    return out.length ? out : [''];
  };

  /**
   * The page's ruled lines. They are collected and drawn together as one path, so a line shared by
   * two boxes is one line: drawn box by box they were drawn twice and came out thicker than others.
   */
  let rules: [number, number, number, number][] = [];
  const rule = (x1: number, y1: number, x2: number, y2: number) => rules.push([x1, y1, x2, y2]);
  const box = (x: number, y: number, w: number, h: number) => { rule(x, y, x + w, y); rule(x, y + h, x + w, y + h); rule(x, y, x, y + h); rule(x + w, y, x + w, y + h); };
  const drawRules = () => {
    doc.save().lineWidth(0.75).lineCap('square').strokeColor(LINE);
    for (const [x1, y1, x2, y2] of rules) doc.moveTo(x1, y1).lineTo(x2, y2);
    doc.stroke().restore();
    rules = [];
  };

  const headerH = 93;
  /** Full-width artwork is taller on a landscape page. */
  const footerH = () => (landscape() ? 106 : 80);

  const header = () => {
    const W = doc.page.width;
    const img = localImage(company.headerUrl);
    if (img) {
      doc.image(img, 0, 4, { fit: [W, headerH - 12], align: 'center' });
      return;
    }
    const logo = localImage(company.logoUrl);
    if (logo) doc.image(logo, W / 2 - 40, 10, { fit: [80, 58], align: 'center', valign: 'center' });
    if (company.nameAr) arText(company.nameAr, W / 2 - 52, 40, 17, { bold: true, color: accent });
    en(company.nameEn.toUpperCase(), W / 2 + 52, 20, 16, { bold: true, color: accent, width: W - 6 - (W / 2 + 52) });
    const ids = [company.crNumber && `C.R NO. ${company.crNumber}`, company.vatNumber && `VAT NO.${company.vatNumber}`].filter(Boolean).join(' | ');
    if (ids) en(ids, 7, 78, 8.5, { bold: true, width: W - 13, align: 'center' });
  };
  const footer = () => {
    const W = doc.page.width;
    const H = doc.page.height;
    const img = localImage(company.footerUrl);
    const top = H - footerH();
    if (img) {
      // Down to the edge of the paper
      doc.image(img, 0, top + 6, { fit: [W, footerH() - 6], align: 'center', valign: 'bottom' });
      return;
    }
    // The orange swoosh of the letterhead, simplified: a band with a slanted end.
    doc.save().moveTo(0, top + 18).lineTo(W * 0.36, top + 18).lineTo(W * 0.42, H).lineTo(0, H).closePath().fill(accent).restore();
    doc.save().moveTo(W * 0.36, top + 18).lineTo(W * 0.39, top + 18).lineTo(W * 0.45, H).lineTo(W * 0.42, H).closePath().fill('#333333').restore();
    const lines = [company.address, [company.phone, company.website].filter(Boolean).join('   '), company.email].filter(Boolean) as string[];
    lines.forEach((t, i) => en(t, W * 0.46, top + 18 + i * 13, 8, { color: MUTED, width: W - 6 - W * 0.46, align: 'center' }));
  };

  /** DRAFT / VOID across the page, behind what is drawn next. */
  const watermark = (mark: string) => {
    const W = doc.page.width;
    const H = doc.page.height;
    doc.save().rotate(-30, { origin: [W / 2, H / 2] }).font(EN_BOLD).fontSize(90).fillColor('#E5E5E5').opacity(0.5).text(mark, 0, H / 2 - 50, { width: W, align: 'center' }).restore().opacity(1);
  };

  /** "TAX INVOICE فاتورة الضريبة" in a ruled bar, centred as one phrase on one baseline. */
  const titleBar = (titleEn: string, titleAr: string, left: number, right: number, y: number) => {
    box(left, y, right - left, 20);
    const gap = 6;
    doc.font(EN_BOLD).fontSize(16.5);
    const enW = doc.widthOfString(titleEn);
    let arW = 0;
    if (hasAr && titleAr) { doc.font('ar-bold').fontSize(15); const words = titleAr.split(' '); arW = gap + words.reduce((a, w) => a + doc.widthOfString(w), 0) + doc.widthOfString(' ') * 1.1 * (words.length - 1); }
    const start = (left + right) / 2 - (enW + arW) / 2;
    line(titleEn, start, y + 16, 16.5, { bold: true });
    if (titleAr) arText(titleAr, start + enW + gap, y + 15, 15, { bold: true, align: 'left' });
  };

  return { EN, EN_BOLD, hasAr, arText, en, line, wrap, textWidth, rule, box, drawRules, header, footer, headerH, footerH, watermark, titleBar, stamp: () => localImage(company.stampUrl) };
}
