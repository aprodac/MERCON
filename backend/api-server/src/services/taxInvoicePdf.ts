/**
 * The printed tax invoice, laid out like the company's own (owner, 22 Nov: MERCON's "TAX INVOICE
 * فاتورة الضريبة" — invoice 164 to Jingdong): letterhead with the C.R / VAT line, a bilingual title
 * bar, the "Invoice To" box (name, address, ATTN#, customer VAT) beside Date / Invoice No. / Due
 * Date / PO No / Company VAT, the line table (No., Date, Description, AWB number, Rate, QTY, VAT %,
 * VAT, Total — headings in English and Arabic, columns ruled to the bottom of the page), the totals
 * (excluding VAT, VAT, including VAT), Note, bank details, the ZATCA QR code, "Approved By" with
 * the stamp, and the footer.
 *
 * The letterhead and footer are the company's own artwork when uploaded (Settings), otherwise
 * drawn from the logo, names and contact details. Arabic is set in Noto Sans Arabic one word at a
 * time, right to left (pdfkit shapes each word but drops the spaces between Arabic words).
 */
import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { getUploadDir } from '../middlewares/upload';
import { splitDetails } from '../utils/invoiceLineText';

export interface TaxInvoiceLine {
  date: Date | null;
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
  timezone: string;
}

const ORANGE = '#F26B4F';
const INK = '#111111';
const MUTED = '#555555';
const LINE = '#222222';

const FONT_DIRS = [path.resolve(__dirname, '../../assets/fonts'), path.resolve(process.cwd(), 'assets/fonts')];
function fontFile(name: string): string | null {
  for (const d of FONT_DIRS) {
    const f = path.join(d, name);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

/** An uploaded image (`/uploads/x.png`) as a local file pdfkit can embed, or null. */
function localImage(url: string | null): string | null {
  if (!url) return null;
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
/** 27/Jul/2026 — the invoice date as on their invoice. */
const longDay = (d: Date, tz: string) => { const p = parts(d, tz); return `${p.d}/${MONTHS[Number(p.m) - 1]}/${p.y}`; };
/** 27/07/2026 */
const slashDay = (d: Date, tz: string) => { const p = parts(d, tz); return `${p.d}/${p.m}/${p.y}`; };
/** 01-06-2026 — the line dates. */
const dashDay = (d: Date, tz: string) => { const p = parts(d, tz); return `${p.d}-${p.m}-${p.y}`; };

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

  const W = doc.page.width; // 595
  const H = doc.page.height; // 842
  const L = 18;
  const R = W - 18;
  const tz = input.timezone;
  const inv = input.invoice;
  const cur = inv.currency || 'SAR';

  /** Arabic text, one word at a time from the right. `x` is the right edge for 'right', left edge for 'left', centre for 'center'. */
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
      doc.text(w, right, y, { lineBreak: false });
      right -= space;
    });
    return total;
  };
  const en = (text: string, x: number, y: number, size: number, opts: { bold?: boolean; width?: number; align?: 'left' | 'right' | 'center'; color?: string } = {}) => {
    doc.font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(opts.color ?? INK)
      .text(text, x, y, { width: opts.width, align: opts.align ?? 'left', lineBreak: Boolean(opts.width) });
  };

  /* ───────── Letterhead and footer ───────── */
  const HEADER_H = 98;
  const FOOTER_H = 70;
  const header = () => {
    const img = localImage(input.company.headerUrl);
    if (img) {
      doc.image(img, 0, 0, { fit: [W, HEADER_H], align: 'center', valign: 'center' });
      return;
    }
    const logo = localImage(input.company.logoUrl);
    if (logo) doc.image(logo, W / 2 - 40, 10, { fit: [80, 58], align: 'center', valign: 'center' });
    if (input.company.nameAr) arText(input.company.nameAr, W / 2 - 52, 22, 17, { bold: true, color: ORANGE });
    en(input.company.nameEn.toUpperCase(), W / 2 + 52, 20, 16, { bold: true, color: ORANGE, width: R - (W / 2 + 52) });
    const ids = [input.company.crNumber && `C.R NO. ${input.company.crNumber}`, input.company.vatNumber && `VAT NO.${input.company.vatNumber}`].filter(Boolean).join(' | ');
    if (ids) en(ids, L, 78, 8.5, { bold: true, width: R - L, align: 'center' });
  };
  const footer = () => {
    const img = localImage(input.company.footerUrl);
    const top = H - FOOTER_H;
    if (img) {
      doc.image(img, 0, top, { fit: [W, FOOTER_H], align: 'center', valign: 'bottom' });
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
    doc.lineWidth(0.8).strokeColor(LINE).rect(L, y, R - L, 22).stroke();
    // "TAX INVOICE فاتورة الضريبة" centred as one phrase, both on one baseline (Noto's ascent is taller)
    doc.font('Helvetica-Bold').fontSize(15);
    const enW = doc.widthOfString('TAX INVOICE ');
    let arW = 0;
    if (hasAr) { doc.font('ar-bold').fontSize(15); arW = 'فاتورة الضريبة'.split(' ').reduce((a, w) => a + doc.widthOfString(w), 0) + doc.widthOfString(' ') * 1.1; }
    const start = (L + R) / 2 - (enW + arW) / 2;
    en('TAX INVOICE', start, y + 4, 15, { bold: true });
    arText('فاتورة الضريبة', start + enW, y - 5.5, 15, { bold: true, align: 'left' });
    y += 22;

    const boxH = 132;
    const split = L + (R - L) * 0.605;
    doc.rect(L, y, R - L, boxH).stroke();
    doc.moveTo(split, y).lineTo(split, y + boxH).stroke();

    const lx = L + 6;
    const vx = L + 128;
    const vw = split - vx - 8;
    en('Invoice To', lx, y + 4, 11, { bold: true });
    en('Name', lx, y + 20, 11, { bold: true });
    arText('اسم الزبون', lx, y + 32, 7.5, { align: 'left' });
    en(input.customer.name.toUpperCase(), vx, y + 21, 9.5, { bold: true, width: vw });
    en('Address', lx, y + 56, 11, { bold: true });
    en((input.customer.address ?? '').toUpperCase(), vx, y + 56, 8, { bold: true, width: vw });
    en('ATTN#', lx, y + 86, 11, { bold: true });
    if (input.customer.attention) en(input.customer.attention.toUpperCase(), vx, y + 87, 8.5, { bold: true, width: vw });
    en('VAT Reg No.', lx, y + 112, 11, { bold: true });
    if (input.customer.vatNumber) en(input.customer.vatNumber, vx, y + 112, 11, { bold: true, width: vw });

    const rx = split + 8;
    const rv = split + 108;
    const row = (label: string, value: string, yy: number) => { en(label, rx, yy, 9.5, { bold: true }); en(value, rv, yy, 9.5, { bold: true, width: R - rv - 4 }); };
    row('Date', longDay(inv.invoiceDate, tz), y + 22);
    row('Invoice No.', inv.number, y + 38);
    row('Due Date', inv.dueDate ? slashDay(inv.dueDate, tz) : '—', y + 58);
    row('PO No', inv.poNumber ?? '', y + 86);
    row('Company VAT', input.company.vatNumber ?? '', y + 114);
    return y + boxH + 4;
  };

  /* ───────── Line table ───────── */
  const COLS = [
    { key: 'no', en: 'No.', ar: 'رقم', w: 32, align: 'left' as const },
    { key: 'date', en: 'Date', ar: 'تاريخ', w: 62, align: 'center' as const },
    { key: 'desc', en: 'Description', ar: 'الوصف', w: 0, align: 'left' as const },
    { key: 'awb', en: 'AWB\nNUMBER', ar: '', w: 52, align: 'left' as const },
    { key: 'rate', en: 'Rate', ar: 'سعر الوحدة', w: 46, align: 'center' as const },
    { key: 'qty', en: 'QTY', ar: 'كمية', w: 26, align: 'center' as const },
    { key: 'vatp', en: `VAT ${num(inv.taxRate, 0)}%`, ar: 'الضريبة', w: 44, align: 'right' as const },
    { key: 'vat', en: 'VAT', ar: 'القيمة الضريبية', w: 50, align: 'right' as const },
    { key: 'total', en: 'Total', ar: 'الإجمالي', w: 56, align: 'right' as const },
  ];
  const fixed = COLS.reduce((a, c) => a + c.w, 0);
  COLS[2].w = R - L - fixed;
  const xs: number[] = [];
  COLS.reduce((x, c) => { xs.push(x); return x + c.w; }, L);
  const HEAD_H = 30;
  const ROW_H = 17.5;
  /** A line with details (job-order answers) gets them under it in small type, up to three lines. */
  const DETAIL_SIZE = 7.2;
  const DETAIL_MAX_H = 3 * 8.8;
  const descW = COLS[2].w - 8;
  const detailH = (details: string) => {
    doc.font('Helvetica').fontSize(DETAIL_SIZE);
    return Math.min(DETAIL_MAX_H, doc.heightOfString(details, { width: descW }));
  };
  const rowH = (l: TaxInvoiceLine) => {
    const { details } = splitDetails(l.description);
    return details ? Math.ceil(15.5 + detailH(details) + 3) : ROW_H;
  };

  const tableHead = (y: number) => {
    doc.lineWidth(0.8).strokeColor(LINE).rect(L, y, R - L, HEAD_H).stroke();
    COLS.forEach((c, i) => {
      const x = xs[i];
      if (c.key === 'awb') en(c.en, x + 2, y + 5, 8, { bold: true, width: c.w - 4, align: 'center' });
      else {
        // One line, shrunk to fit its column ("VAT 15%" must not wrap into the Arabic below it)
        let size = 8.5;
        doc.font('Helvetica-Bold');
        while (size > 6 && doc.fontSize(size).widthOfString(c.en) > c.w - 4) size -= 0.5;
        en(c.en, x + 2, y + 3, size, { bold: true, width: c.w - 4, align: c.key === 'no' ? 'left' : 'center' });
      }
      if (c.ar) arText(c.ar, c.key === 'no' ? x + 3 : x + c.w / 2, y + 13, 7, { align: c.key === 'no' ? 'left' : 'center' });
    });
    return y + HEAD_H;
  };
  const columnRules = (top: number, bottom: number) => {
    doc.lineWidth(0.8).strokeColor(LINE);
    doc.moveTo(L, top).lineTo(L, bottom).stroke();
    doc.moveTo(R, top).lineTo(R, bottom).stroke();
    xs.slice(1).forEach((x) => doc.moveTo(x, top).lineTo(x, bottom).stroke());
  };
  const lineRow = (n: number, l: TaxInvoiceLine, y: number) => {
    const { main, details } = splitDetails(l.description);
    const cells: Record<string, string> = {
      no: String(n),
      date: l.date ? dashDay(l.date, tz) : '',
      desc: main.toUpperCase(),
      awb: l.awb ?? '',
      rate: num(l.rate),
      qty: num(l.quantity, Number.isInteger(l.quantity) ? 0 : 2),
      vatp: num(l.taxRate, 0),
      vat: num(l.taxAmount),
      total: num(l.amount + l.taxAmount),
    };
    COLS.forEach((c, i) => {
      doc.font('Helvetica').fontSize(c.key === 'desc' ? 8.8 : 8.8).fillColor(INK);
      const text = cells[c.key];
      doc.text(text, xs[i] + 4, y + 4, { width: c.w - 8, align: c.key === 'desc' || c.key === 'awb' || c.key === 'no' ? 'left' : c.key === 'qty' || c.key === 'date' ? 'center' : 'right', lineBreak: false, ellipsis: true, height: ROW_H });
    });
    if (details) {
      const d = COLS.findIndex((c) => c.key === 'desc');
      doc.font('Helvetica').fontSize(DETAIL_SIZE).fillColor('#555555').text(details, xs[d] + 4, y + 15.5, { width: descW, ellipsis: true, height: detailH(details) + 1 });
      doc.fillColor(INK);
    }
  };

  /* ───────── Totals and the bottom boxes ───────── */
  const TOTALS_H = 236;
  const totalsBlock = (y: number) => {
    // "Total" row with the amount before VAT under Rate, like their sheet
    doc.lineWidth(0.8).strokeColor(LINE).rect(L, y, R - L, 18).stroke();
    en('Total', L + 6, y + 4, 10, { bold: true });
    en(num(inv.subtotal), xs[4] - 6, y + 4, 9.5, { bold: true, width: 80, align: 'left' });
    y += 18;
    const boxH = 66;
    doc.rect(L, y, R - L, boxH).stroke();
    const lx = L + (R - L) * 0.43;
    const row = (enLabel: string, arLabel: string, value: string, yy: number) => {
      en(enLabel, lx, yy, 10.5, { bold: true });
      doc.font('Helvetica-Bold').fontSize(10.5);
      const w = doc.widthOfString(enLabel + ' ');
      arText(arLabel, lx + w, yy - 4, 9, { bold: true, align: 'left' });
      en(':', lx + 214, yy, 10.5, { bold: true });
      en(value, R - 120, yy, 10.5, { bold: true, width: 114, align: 'right' });
    };
    row('Total Excluding VAT/', 'المبلغ قبل الضريبة', num(inv.subtotal), y + 8);
    row(`Total VAT ${num(inv.taxRate, 0)}% /`, 'مجموع الضريبة', num(inv.taxAmount), y + 26);
    row('Total Amount including VAT /', 'إجمالي المبلغ', `${cur} ${num(inv.total)}`, y + 44);
    y += boxH;
    doc.rect(L, y, R - L, 28).stroke();
    en('Note', L + 6, y + 8, 11, { bold: true });
    if (inv.notes) en(inv.notes, L + 50, y + 5, 8.5, { width: R - L - 60 });
    y += 28;

    const bh = 120;
    const bankW = (R - L) * 0.38;
    const qrW = (R - L) * 0.18;
    doc.rect(L, y, R - L, bh).stroke();
    doc.moveTo(L + bankW, y).lineTo(L + bankW, y + bh).stroke();
    doc.moveTo(L + bankW + qrW, y).lineTo(L + bankW + qrW, y + bh).stroke();

    // Bank details
    let by = y + 5;
    en('Bank Details:', L + 6, by, 11, { bold: true });
    doc.moveTo(L + 6, by + 12).lineTo(L + 82, by + 12).lineWidth(0.6).stroke().lineWidth(0.8);
    by += 17;
    for (const b of input.banks.slice(0, 2)) {
      en(`Bank Name: ${b.name}`, L + 10, by, 8.8, { bold: true, width: bankW - 14 });
      by += 12;
      if (b.accountNumber) { en(`Account No: ${b.accountNumber}`, L + 10, by, 8.8, { bold: true, width: bankW - 14 }); by += 12; }
      if (b.iban) { en(`IBAN: ${b.iban}`, L + 10, by, 8.8, { bold: true, width: bankW - 14 }); by += 12; }
      by += 5;
    }
    if (!input.banks.length) en('Add bank accounts under Finance → Bank accounts.', L + 10, by, 8, { color: MUTED, width: bankW - 14 });

    // ZATCA QR
    const seller = input.company.nameAr || input.company.nameEn;
    if (inv.zatcaQr || input.company.vatNumber) {
      const payload = inv.zatcaQr || zatcaQrPayload({ seller, vatNumber: input.company.vatNumber!, timestamp: inv.issuedAt, total: inv.total, vat: inv.taxAmount });
      const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
      const size = qr.modules.size;
      const box = Math.min(qrW - 14, bh - 14);
      const cell = box / size;
      const qx = L + bankW + (qrW - box) / 2;
      const qy = y + (bh - box) / 2;
      doc.save().fillColor('#000000');
      for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (qr.modules.get(r, c)) doc.rect(qx + c * cell, qy + r * cell, cell + 0.05, cell + 0.05).fill();
      doc.restore();
    }

    // Approved by + stamp
    const ax = L + bankW + qrW;
    en('Approved', ax + 12, y + 46, 11, { bold: true });
    en('By', ax + 12, y + 59, 11, { bold: true });
    const stamp = localImage(input.company.stampUrl);
    const sw = R - ax - 80;
    doc.rect(ax + 72, y + 6, sw, bh - 12).stroke();
    if (stamp) doc.image(stamp, ax + 76, y + 10, { fit: [sw - 8, bh - 20], align: 'center', valign: 'center' });
    return y + bh;
  };

  /* ───────── Pages ───────── */
  const lines = input.lines;
  const bottomLimit = H - FOOTER_H - 6;
  let i = 0;
  let page = 0;
  for (;;) {
    if (page > 0) doc.addPage({ size: 'A4', margin: 0 });
    header();
    footer();
    if (inv.status === 'Draft') {
      doc.save().rotate(-30, { origin: [W / 2, H / 2] }).font('Helvetica-Bold').fontSize(90).fillColor('#E5E5E5').opacity(0.5).text('DRAFT', 0, H / 2 - 50, { width: W, align: 'center' }).restore().opacity(1);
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
    const lastRoom = fit(bottomLimit - TOTALS_H);
    const remaining = lines.length - i;
    const isLast = remaining <= lastRoom;
    // Keep at least one row for the page with the totals, so it never shows an empty table.
    const take = isLast ? remaining : Math.max(1, Math.min(remaining - 1, rowsRoom));
    let rowY = y;
    for (let k = 0; k < take; k++, i++) { lineRow(i + 1, lines[i], rowY); rowY += rowH(lines[i]); }
    const tableBottom = isLast ? bottomLimit - TOTALS_H : bottomLimit;
    columnRules(top + HEAD_H, tableBottom);
    if (!isLast) doc.moveTo(L, tableBottom).lineTo(R, tableBottom).stroke();
    if (isLast) { totalsBlock(tableBottom); break; }
    page++;
    if (page > 60) break;
  }
  doc.end();
}

/* ───────── Description in their style ───────── */

/** "10 TON RUH TO JED", "10 TON RUH TO RUH (ROUND TRIP)", "10 TON RUH TO BUR & HAIL". */
export function tripLineDescription(trip: {
  size: string | null;
  stops: { type: string; code: string | null; name: string | null }[];
}): string | null {
  const place = (s: { code: string | null; name: string | null }) => (s.code || s.name || '').trim();
  const stops = trip.stops.filter((s) => place(s));
  if (stops.length < 2) return null;
  const from = place(stops[0]);
  const drops = stops.slice(1).filter((s) => s.type !== 'Rest' && s.type !== 'Refuel').map(place);
  const last = drops[drops.length - 1];
  const round = last && last.toUpperCase() === from.toUpperCase();
  const between = (round ? drops.slice(0, -1) : drops).filter((d, idx, a) => d.toUpperCase() !== from.toUpperCase() && a.indexOf(d) === idx);
  const to = round ? (between.length ? `${between.join(' & ')}` : from) : between.join(' & ');
  const size = (trip.size ?? '').trim();
  return `${size ? `${size} ` : ''}${from} TO ${to}${round ? ' (ROUND TRIP)' : ''}`.toUpperCase();
}
