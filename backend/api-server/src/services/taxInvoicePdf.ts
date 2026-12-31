/**
 * The printed tax invoice, laid out like the company's own (owner, 22 Nov: MERCON's "TAX INVOICE
 * فاتورة الضريبة" — invoice 164 to Jingdong): letterhead with the C.R / VAT line, a bilingual title
 * bar, the "Invoice To" box (name, address, ATTN#, customer VAT) beside Date / Invoice No. / Due
 * Date / PO No / Company VAT, the line table (No., Date, Description, AWB number, Rate, QTY, VAT %,
 * VAT, Total — headings in English and Arabic, columns ruled to the bottom of the page), the totals
 * (excluding VAT, VAT, including VAT), Note, bank details, the ZATCA QR code, "Approved By" with
 * the stamp, and the footer.
 *
 * The letterhead and footer are the company's own artwork when uploaded (Settings), MERCON's
 * bundled one, otherwise drawn from the logo, names and contact details. Arabic is set in Noto Sans Arabic one word at a
 * time, right to left (pdfkit shapes each word but drops the spaces between Arabic words).
 */
import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { getUploadDir } from '../middlewares/upload';
import { splitDetails } from '../utils/invoiceLineText';

export interface TaxInvoiceLine {
  /** A Date, or the day itself as YYYY-MM-DD. */
  date: Date | string | null;
  description: string;
  awb: string | null;
  rate: number;
  quantity: number;
  taxRate: number;
  taxAmount: number;
  amount: number; // excl. VAT
}

export interface TaxInvoiceInput {
  invoice: {
    number: string;
    status: string;
    invoiceDate: Date;
    dueDate: Date | null;
    poNumber: string | null;
    currency: string;
    subtotal: number;
    taxAmount: number;
    total: number;
    taxRate: number;
    notes: string | null;
    /** When it was issued (ZATCA QR timestamp); the invoice date for a draft. */
    issuedAt: Date;
    /** The Phase-2 QR ZATCA cleared / we reported (base64 TLV); replaces the basic QR when present. */
    zatcaQr?: string | null;
  };
  customer: { name: string; address: string | null; attention: string | null; vatNumber: string | null };
  company: {
    nameEn: string;
    nameAr: string | null;
    vatNumber: string | null;
    crNumber: string | null;
    logoUrl: string | null;
    headerUrl: string | null;
    footerUrl: string | null;
    stampUrl: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    website: string | null;
  };
  banks: { name: string; accountNumber: string | null; iban: string | null }[];
  lines: TaxInvoiceLine[];
  /** First and last day billed (YYYY-MM-DD): "Invoice for the period of 01-March-2026 to 31-March-2026". */
  period?: { from: string; to: string } | null;
  timezone: string;
}

const ORANGE = '#F26B4F';
const INK = '#111111';
const MUTED = '#555555';
const LINE = '#222222';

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
/** An uploaded image (`/uploads/x.png`) or a bundled one as a local file pdfkit can embed, or null. */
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

const num = (v: number, digits = 2) => v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function parts(d: Date, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { y: p.year, m: p.month, d: p.day };
}
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** 27/Jul/2026 — the invoice date as on their invoice. */
const longDay = (d: Date, tz: string) => { const p = parts(d, tz); return `${p.d}/${MONTHS[Number(p.m) - 1]}/${p.y}`; };
/** 27/07/2026 */
const slashDay = (d: Date, tz: string) => { const p = parts(d, tz); return `${p.d}/${p.m}/${p.y}`; };
/** 01-06-2026 — the line dates. */
const dashDay = (d: Date | string, tz: string) => { if (typeof d === 'string') return d.split('-').reverse().join('-'); const p = parts(d, tz); return `${p.d}-${p.m}-${p.y}`; };

/**
 * ZATCA's QR (tags 1–5, TLV, base64): seller name, VAT number, timestamp, total with VAT, VAT.
 * The same five fields Phase 1 requires; Phase 2 adds signature tags once invoices are signed.
 */
export function zatcaQrPayload(f: { seller: string; vatNumber: string; timestamp: Date; total: number; vat: number }): string {
  const tlv = (tag: number, value: string) => {
    const v = Buffer.from(value, 'utf8');
    return Buffer.concat([Buffer.from([tag, v.length]), v]);
  };
  return Buffer.concat([
    tlv(1, f.seller),
    tlv(2, f.vatNumber),
    tlv(3, f.timestamp.toISOString().replace(/\.\d{3}Z$/, 'Z')),
    tlv(4, f.total.toFixed(2)),
    tlv(5, f.vat.toFixed(2)),
  ]).toString('base64');
}

export function renderTaxInvoicePdf(input: TaxInvoiceInput, out: NodeJS.WritableStream) {
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `Tax invoice ${input.invoice.number}`, Author: input.company.nameEn } });
  doc.pipe(out);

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
  const draft = input.invoice.status === 'Draft';

  const W = doc.page.width; // 595
  const H = doc.page.height; // 842
  // Positions below are measured on the company's own invoices (134 and 200), in A4 points
  const L = 7;
  const R = W - 6;
  const tz = input.timezone;
  const inv = input.invoice;
  const cur = inv.currency || 'SAR';

  /** Arabic text on the baseline `y`, one word at a time from the right. `x` is the right edge for 'right', left edge for 'left', centre for 'center'. */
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
  const en = (text: string, x: number, y: number, size: number, opts: { bold?: boolean; width?: number; align?: 'left' | 'right' | 'center'; color?: string } = {}) => {
    doc.font(opts.bold ? EN_BOLD : EN).fontSize(size).fillColor(opts.color ?? INK)
      .text(text, x, y, { width: opts.width, align: opts.align ?? 'left', lineBreak: Boolean(opts.width) });
  };
  /** One line of English on the baseline `y`, shrunk (to 6pt) to fit `width`. `x` is the left edge of the width. */
  const line = (text: string, x: number, y: number, size: number, opts: { bold?: boolean; width?: number; align?: 'left' | 'right' | 'center'; color?: string } = {}) => {
    doc.font(opts.bold ? EN_BOLD : EN).fontSize(size);
    if (opts.width) while (size > 6 && doc.widthOfString(text) > opts.width) doc.fontSize((size -= 0.25));
    const w = doc.widthOfString(text);
    const left = !opts.width || !opts.align || opts.align === 'left' ? x : opts.align === 'right' ? x + opts.width - w : x + (opts.width - w) / 2;
    doc.fillColor(opts.color ?? INK).text(text, left, y, { lineBreak: false, baseline: 'alphabetic' });
    return w;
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

  /* ───────── Letterhead and footer ───────── */
  const HEADER_H = 93;
  const FOOTER_H = 80;
  const header = () => {
    const img = localImage(input.company.headerUrl);
    if (img) {
      doc.image(img, 0, 4, { fit: [W, HEADER_H - 12], align: 'center' });
      return;
    }
    const logo = localImage(input.company.logoUrl);
    if (logo) doc.image(logo, W / 2 - 40, 10, { fit: [80, 58], align: 'center', valign: 'center' });
    if (input.company.nameAr) arText(input.company.nameAr, W / 2 - 52, 40, 17, { bold: true, color: ORANGE });
    en(input.company.nameEn.toUpperCase(), W / 2 + 52, 20, 16, { bold: true, color: ORANGE, width: R - (W / 2 + 52) });
    const ids = [input.company.crNumber && `C.R NO. ${input.company.crNumber}`, input.company.vatNumber && `VAT NO.${input.company.vatNumber}`].filter(Boolean).join(' | ');
    if (ids) en(ids, L, 78, 8.5, { bold: true, width: R - L, align: 'center' });
  };
  const footer = () => {
    const img = localImage(input.company.footerUrl);
    const top = H - FOOTER_H;
    if (img) {
      doc.image(img, 0, top, { fit: [W, FOOTER_H - 6], align: 'center' });
      return;
    }
    // The orange swoosh of their letterhead, simplified: a band with a slanted end.
    doc.save().moveTo(0, top + 18).lineTo(W * 0.36, top + 18).lineTo(W * 0.42, H).lineTo(0, H).closePath().fill(ORANGE).restore();
    doc.save().moveTo(W * 0.36, top + 18).lineTo(W * 0.39, top + 18).lineTo(W * 0.45, H).lineTo(W * 0.42, H).closePath().fill('#333333').restore();
    const lines = [input.company.address, [input.company.phone, input.company.website].filter(Boolean).join('   '), input.company.email].filter(Boolean) as string[];
    lines.forEach((t, i) => en(t, W * 0.46, top + 18 + i * 13, 8, { color: MUTED, width: R - W * 0.46, align: 'center' }));
  };

  /* ───────── Title bar + "Invoice To" box ───────── */
  const titleAndParties = (): number => {
    let y = HEADER_H + 4;
    box(L, y, R - L, 20);
    // "TAX INVOICE فاتورة الضريبة" centred as one phrase, both on one baseline
    const titleEn = draft ? 'DRAFT INVOICE' : 'TAX INVOICE';
    const titleAr = draft ? 'مسودة فاتورة' : 'فاتورة الضريبة';
    const gap = 6;
    doc.font(EN_BOLD).fontSize(16.5);
    const enW = doc.widthOfString(titleEn);
    let arW = 0;
    if (hasAr) { doc.font('ar-bold').fontSize(15); arW = gap + titleAr.split(' ').reduce((a, w) => a + doc.widthOfString(w), 0) + doc.widthOfString(' ') * 1.1; }
    const start = (L + R) / 2 - (enW + arW) / 2;
    line(titleEn, start, y + 16, 16.5, { bold: true });
    arText(titleAr, start + enW + gap, y + 15, 15, { bold: true, align: 'left' });
    y += 23;

    const boxH = 131;
    const split = 364;
    box(L, y, R - L, boxH);
    rule(split, y, split, y + boxH);

    const lx = 12;
    const vx = 93.5;
    const vw = split - vx - 6;
    const rx = 369;
    const rv = 450;
    const label = (text: string, x: number, yy: number, size = 10.5) => line(text, x, yy, size, { bold: true });
    label('Invoice To', lx, y + 10.5);
    label('Name', lx, y + 24.5);
    arText('اسم الزبون', lx, y + 37, 8, { bold: true, align: 'left' });
    line(input.customer.name, vx, y + 24.5, 9.8, { bold: true, width: vw });
    label('Address', lx, y + 60);
    if (input.customer.address) {
      let size = 8.4;
      doc.font(EN_BOLD).fontSize(size);
      while (size > 6.5 && doc.heightOfString(input.customer.address, { width: vw }) > 31) doc.fontSize((size -= 0.2));
      doc.fillColor(INK).text(input.customer.address, vx, y + 52, { width: vw, height: 32, ellipsis: true });
    }
    label('ATTN#', lx, y + 89);
    if (input.customer.attention) line(input.customer.attention, vx, y + 89, 9.8, { bold: true, width: vw });
    label('VAT Reg No.', lx, y + 119.5);
    if (input.customer.vatNumber) line(input.customer.vatNumber, vx, y + 119.5, 10.8, { bold: true, width: vw });

    const row = (name: string, value: string, yy: number) => { label(name, rx, yy, 9.6); line(value, rv, yy, 9.4, { bold: true, width: R - rv - 5 }); };
    row('Date', longDay(inv.invoiceDate, tz), y + 25);
    row('Invoice No.', inv.number, y + 39.5);
    row('Due Date', inv.dueDate ? slashDay(inv.dueDate, tz) : '', y + 59.5);
    row('PO No', inv.poNumber ?? '', y + 88);
    row('Company VAT', input.company.vatNumber ?? '', y + 120);
    return y + boxH + 4;
  };

  /* ───────── Line table ───────── */
  const COLS = [
    { key: 'no', en: 'No.', ar: 'رقم', w: 25, align: 'left' as const },
    { key: 'date', en: 'Date', ar: 'تاريخ', w: 60, align: 'center' as const },
    { key: 'desc', en: 'Description', ar: 'الوصف', w: 0, align: 'left' as const },
    { key: 'awb', en: 'AWB', ar: '', w: 52, align: 'left' as const },
    { key: 'rate', en: 'Rate', ar: 'سعر الوحدة', w: 46, align: 'right' as const },
    { key: 'qty', en: 'QTY', ar: 'كمية', w: 28, align: 'center' as const },
    { key: 'vatp', en: `VAT ${num(inv.taxRate, 0)}%`, ar: 'الضريبة', w: 35, align: 'right' as const },
    { key: 'vat', en: 'VAT', ar: 'القيمة الضريبية', w: 46, align: 'right' as const },
    { key: 'total', en: 'Total', ar: 'القيمة الإجمالية', w: 51, align: 'right' as const },
  ];
  const fixed = COLS.reduce((a, c) => a + c.w, 0);
  COLS[2].w = Math.round(R - L - fixed);
  const xs: number[] = [];
  COLS.reduce((x, c) => { xs.push(x); return x + c.w; }, L);
  const HEAD_H = 28;
  const ROW_H = 17.5;
  /** A line with details (job-order answers) gets them under it in small type, up to three lines. */
  const DETAIL_SIZE = 7.2;
  const DETAIL_MAX_H = 3 * 8.8;
  const descW = COLS[2].w - 8;
  const detailH = (details: string) => {
    doc.font(EN).fontSize(DETAIL_SIZE);
    return Math.min(DETAIL_MAX_H, doc.heightOfString(details, { width: descW }));
  };
  /** A long description takes a second line, as on their sheet: never cut short. */
  const DESC_LINE = 15;
  const mainText = (main: string) => {
    const text = main.toUpperCase().replace(/\b(1[02])HRS\b/g, '$1hrs');
    let size = 9.4;
    doc.font(EN).fontSize(size);
    while (size > 9 && doc.widthOfString(text) > descW) doc.fontSize((size -= 0.1));
    if (doc.widthOfString(text) <= descW) return { size, lines: [text] };
    const out: string[] = [];
    let cur = '';
    for (const w of text.split(' ')) {
      if (cur && doc.widthOfString(`${cur} ${w}`) > descW) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
    }
    out.push(cur);
    return { size, lines: out.length > 3 ? [...out.slice(0, 2), out.slice(2).join(' ')] : out };
  };
  const extraH = (main: string) => (mainText(main).lines.length - 1) * DESC_LINE;
  const rowH = (l: TaxInvoiceLine) => {
    const { main, details } = splitDetails(l.description);
    return (details ? Math.ceil(15.5 + detailH(details) + 3) : ROW_H) + extraH(main);
  };

  const tableHead = (y: number) => {
    box(L, y, R - L, HEAD_H);
    COLS.forEach((c, i) => {
      if (c.key === 'awb') {
        line('AWB', xs[i] + 2, y + 13, 8.2, { bold: true, width: c.w - 4, align: 'center' });
        line('NUMBER', xs[i] + 2, y + 23, 8.2, { bold: true, width: c.w - 4, align: 'center' });
        return;
      }
      line(c.en, xs[i] + 1.5, y + 11, 8.2, { bold: true, width: c.w - 3, align: 'center' });
      arText(c.ar, xs[i] + c.w / 2, y + 22.5, c.key === 'vat' || c.key === 'total' || c.key === 'rate' ? 6.4 : 7.4, { bold: true, align: 'center' });
    });
    return y + HEAD_H;
  };
  const columnRules = (top: number, bottom: number) => {
    [L, R, ...xs.slice(1)].forEach((x) => rule(x, top, x, bottom));
  };
  const lineRow = (n: number, l: TaxInvoiceLine, y: number) => {
    const { main, details } = splitDetails(l.description);
    const cells: Record<string, string> = {
      no: String(n),
      date: l.date ? dashDay(l.date, tz) : '',
      desc: '',
      awb: l.awb ?? '',
      rate: num(l.rate),
      qty: num(l.quantity, Number.isInteger(l.quantity) ? 0 : 2),
      vatp: num(l.taxRate, 0),
      vat: num(l.taxAmount),
      total: num(l.amount + l.taxAmount),
    };
    COLS.forEach((c, i) => {
      doc.font(EN).fontSize(9).fillColor(INK);
      const text = cells[c.key];
      if (c.key === 'desc') {
        const t = mainText(main);
        t.lines.forEach((part, k) => line(part, xs[i] + 4, y + 12 + k * DESC_LINE, t.size, { width: c.w - 8 }));
      } else line(text, xs[i] + 3, y + 12, 9, { width: c.w - 6, align: c.align }); // shrinks to fit rather than lose digits
    });
    if (details) {
      const d = COLS.findIndex((c) => c.key === 'desc');
      doc.font(EN).fontSize(DETAIL_SIZE).fillColor('#555555').text(details, xs[d] + 4, y + 15.5 + extraH(main), { width: descW, ellipsis: true, height: detailH(details) + 1 });
      doc.fillColor(INK);
    }
  };

  /* ───────── Totals and the bottom boxes ───────── */
  const TOTALS_H = 222;
  /** Under the last row, in the description column, as on their invoices. */
  const longDate = (d: string) => { const [yy, mm, dd] = d.split('-'); return `${dd}-${MONTH_NAMES[Number(mm) - 1]}-${yy}`; };
  const periodText = input.period ? ['Invoice for the period of', `${longDate(input.period.from)} to ${longDate(input.period.to)}`] : [];
  const PERIOD_H = periodText.length ? 38 : 0;
  const totalsBlock = (y: number) => {
    // "Total" row with the amount before VAT ending under the Rate column, like their sheet
    box(L, y, R - L, 20);
    line('Total', 19, y + 12, 10, { bold: true });
    line(num(inv.subtotal), xs[4] - 60, y + 13, 9.4, { bold: true, width: xs[5] - 3 - (xs[4] - 60), align: 'right' });
    y += 20;
    const boxH = 58;
    box(L, y, R - L, boxH);
    const lx = 270;
    const row = (enLabel: string, arLabel: string, value: string, yy: number) => {
      const w = line(enLabel, lx, yy, 10, { bold: true });
      const a = arText(arLabel, lx + w + 5, yy, 9.5, { bold: true, align: 'left' });
      line(':', lx + w + a + 9, yy, 10, { bold: true });
      line(value, R - 114, yy, 9.6, { bold: true, width: 108, align: 'right' });
    };
    row('Total Excluding VAT/', 'المبلغ قبل الضريبة', num(inv.subtotal), y + 16);
    row(`Total VAT ${num(inv.taxRate, 0)}% /`, 'مجموع الضريبة', num(inv.taxAmount), y + 32);
    row('Total Amount including VAT /', 'إجمالي المبلغ', `${cur} ${num(inv.total)}`, y + 50);
    y += boxH;
    box(L, y, R - L, 24);
    line('Note', 11, y + 13, 10, { bold: true });
    if (inv.notes) {
      doc.font(EN).fontSize(8.5);
      const nh = Math.min(20, doc.heightOfString(inv.notes, { width: R - L - 60 }));
      doc.fillColor(INK).text(inv.notes, L + 50, y + 12 - nh / 2, { width: R - L - 60, height: 20, ellipsis: true });
    }
    y += 24;

    // Two boxes with the QR code standing free between them
    const bh = 120;
    const bankR = 236;
    const appL = 339;
    box(L, y, bankR - L, bh);
    box(appL, y, R - appL, bh);

    // Bank details
    const underlined = (text: string, x: number, yy: number, size: number, width: number) => {
      const w = Math.min(width, line(text, x, yy, size, { bold: true, width }));
      doc.save().lineWidth(0.8).strokeColor(INK).moveTo(x, yy + 1.6).lineTo(x + w, yy + 1.6).stroke().restore();
    };
    underlined('Bank Details:', 11, y + 15, 11.5, 200);
    const bw = bankR - 16 - 4;
    let by = y + 32;
    for (const b of input.banks.slice(0, 2)) {
      underlined(`Bank Name: ${b.name}`, 16, by, 10, bw);
      if (b.accountNumber) line(`Account No: ${b.accountNumber}`, 16, (by += 13.5), 10, { bold: true, width: bw });
      if (b.iban) line(`IBAN: ${b.iban}`, 16, (by += 14.5), 10, { bold: true, width: bw });
      by += 19.5;
    }
    if (!input.banks.length) en('Add bank accounts under Finance → Bank accounts.', 16, y + 28, 8, { color: MUTED, width: bw });

    // ZATCA QR: only once the invoice is approved. A draft must not pass for a tax invoice.
    const seller = input.company.nameAr || input.company.nameEn;
    if (draft) {
      en('The QR code is added when this invoice is approved', bankR + 10, y + bh / 2 - 15, 8.5, { color: MUTED, width: appL - bankR - 20, align: 'center' });
    } else if (inv.zatcaQr || input.company.vatNumber) {
      const payload = inv.zatcaQr || zatcaQrPayload({ seller, vatNumber: input.company.vatNumber!, timestamp: inv.issuedAt, total: inv.total, vat: inv.taxAmount });
      const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
      const size = qr.modules.size;
      const side = 89;
      const cell = side / size;
      const qx = 245;
      const qy = y + 12;
      doc.save().fillColor('#000000');
      for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (qr.modules.get(r, c)) doc.rect(qx + c * cell, qy + r * cell, cell + 0.05, cell + 0.05).fill();
      doc.restore();
    }

    // Approved by + stamp
    line(draft ? 'Not' : 'Approved', 351, y + 49, 10.2, { bold: true });
    line(draft ? 'approved yet' : 'By', 351, y + 61, 10.2, { bold: true });
    const stamp = draft ? null : localImage(input.company.stampUrl);
    if (!draft) {
      if (stamp) doc.image(stamp, 432, y + 8, { fit: [106, 104], align: 'center', valign: 'center' });
      doc.save().lineWidth(0.5).strokeColor('#888888').rect(424, y + 5, 122, 110).stroke().restore();
    }
    return y + bh;
  };

  /* ───────── Pages ───────── */
  const lines = input.lines;
  const bottomLimit = H - FOOTER_H - 5;
  let i = 0;
  let page = 0;
  for (;;) {
    if (page > 0) doc.addPage({ size: 'A4', margin: 0 });
    header();
    footer();
    const mark = draft ? 'DRAFT' : inv.status === 'Void' ? 'VOID' : null;
    if (mark) {
      doc.save().rotate(-30, { origin: [W / 2, H / 2] }).font(EN_BOLD).fontSize(90).fillColor('#E5E5E5').opacity(0.5).text(mark, 0, H / 2 - 50, { width: W, align: 'center' }).restore().opacity(1);
    }
    let y = titleAndParties();
    const top = y;
    y = tableHead(y);
    // Room on this page for rows: leave the totals block when these are the last rows.
    // Rows are added up by height (a line with details is taller); with plain rows this is
    // the same as counting ROW_H rows.
    const fit = (limit: number) => {
      let used = 0; let k = 0;
      while (i + k < lines.length && used + rowH(lines[i + k]) <= limit - y) { used += rowH(lines[i + k]); k++; }
      return k;
    };
    const rowsRoom = fit(bottomLimit);
    const lastRoom = fit(bottomLimit - TOTALS_H - PERIOD_H);
    const remaining = lines.length - i;
    const isLast = remaining <= lastRoom;
    // Keep at least one row for the page with the totals, so it never shows an empty table.
    const take = isLast ? remaining : Math.max(1, Math.min(remaining - 1, rowsRoom));
    let rowY = y;
    for (let k = 0; k < take; k++, i++) { lineRow(i + 1, lines[i], rowY); rowY += rowH(lines[i]); }
    const tableBottom = isLast ? bottomLimit - TOTALS_H : bottomLimit;
    columnRules(top + HEAD_H, tableBottom);
    if (isLast) if (periodText.length) { rule(xs[2] + 4, rowY + 5, xs[2] + 150, rowY + 5); periodText.forEach((t, k) => line(t, xs[2] + 5, rowY + 17 + k * 16, 9.4, { width: descW })); }
    if (!isLast) rule(L, tableBottom, R, tableBottom);
    else totalsBlock(tableBottom);
    drawRules();
    if (isLast) break;
    page++;
    if (page > 60) break;
  }
  doc.end();
}
