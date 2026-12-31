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
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { splitDetails } from '../utils/invoiceLineText';
import { INK, MUTED, dashDay, dayParts as parts, letterheadKit, localImage, num, type LetterheadCompany } from './letterheadKit';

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
  /** A credit note prints on the same form (owner, 31 Dec: their "TAX CREDIT NOTE" 44 to iMile). */
  kind?: 'invoice' | 'creditNote';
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
    /** Credit note: the invoice it corrects. */
    againstInvoice?: string | null;
  };
  customer: { name: string; address: string | null; attention: string | null; vatNumber: string | null };
  company: LetterheadCompany;
  banks: { name: string; accountNumber: string | null; iban: string | null }[];
  lines: TaxInvoiceLine[];
  /** First and last day billed (YYYY-MM-DD): "Invoice for the period of 01-March-2026 to 31-March-2026". */
  period?: { from: string; to: string } | null;
  timezone: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** 27/Jul/2026 — the invoice date as on their invoice. */
const longDay = (d: Date, tz: string) => { const p = parts(d, tz); return `${p.d}/${MONTHS[Number(p.m) - 1]}/${p.y}`; };
/** 27/07/2026 */
const slashDay = (d: Date, tz: string) => { const p = parts(d, tz); return `${p.d}/${p.m}/${p.y}`; };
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
  const credit = input.kind === 'creditNote';
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `${credit ? 'Tax credit note' : 'Tax invoice'} ${input.invoice.number}`, Author: input.company.nameEn } });
  doc.pipe(out);

  const { EN, EN_BOLD, arText, en, line, rule, box, drawRules, header, footer, headerH: HEADER_H, footerH, titleBar, watermark } = letterheadKit(doc, input.company);
  const FOOTER_H = footerH();
  const draft = input.invoice.status === 'Draft';

  const W = doc.page.width; // 595
  const H = doc.page.height; // 842
  // Positions below are measured on the company's own invoices (134 and 200), in A4 points
  const L = 7;
  const R = W - 6;
  const tz = input.timezone;
  const inv = input.invoice;
  const cur = inv.currency || 'SAR';

  /* ───────── Title bar + "Invoice To" box ───────── */
  const titleAndParties = (): number => {
    let y = HEADER_H + 4;
    titleBar(draft ? 'DRAFT INVOICE' : credit ? 'TAX CREDIT NOTE' : 'TAX INVOICE', draft ? 'مسودة فاتورة' : credit ? 'إشعار دائن ضريبي' : 'فاتورة الضريبة', L, R, y);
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
    row(credit ? 'Credit Note No.' : 'Invoice No.', inv.number, y + 39.5);
    row('Due Date', inv.dueDate ? slashDay(inv.dueDate, tz) : '', y + 59.5);
    if (credit) row('Against Inv.', inv.againstInvoice ?? '', y + 88);
    else row('PO No', inv.poNumber ?? '', y + 88);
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
      watermark(mark);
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
