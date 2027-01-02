/**
 * Payslips, English and Arabic side by side, one page a person. Arabic is set one word at a time,
 * right to left: pdfkit shapes each word but drops the spaces between Arabic words (taxInvoicePdf.ts).
 */
import PDFDocument from 'pdfkit';
import { fontFile, localImage } from '../letterheadKit';

export interface Payslip {
  name: string;
  nameAr: string | null;
  code: string | null;
  job: string | null;
  department: string | null;
  idNumber: string | null;
  iban: string | null;
  bank: string | null;
  payMethod: string;
  daysPaid: number;
  earnings: [string, string, number][];
  /** The fourth part is a small line under the label: which days, for absence. */
  deductions: [string, string, number, string?][];
  gross: number;
  net: number;
  paidOn: string | null;
  note: string | null;
}
export interface PayslipInput {
  company: { nameEn: string; nameAr: string | null; logoUrl: string | null; crNumber: string | null; address: string | null };
  month: { en: string; ar: string };
  ref: string;
  currency: string;
  slips: Payslip[];
}

const INK = '#1A1C20';
const MUTED = '#6B6F78';
const RULE = '#D9DBE0';
const money = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function renderPayslips(input: PayslipInput, out: NodeJS.WritableStream) {
  const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false, info: { Title: `Payslips ${input.month.en}`, Author: input.company.nameEn } });
  doc.pipe(out);
  const reg = (name: string, file: string, fallback: string) => { const f = fontFile(file); if (f) { doc.registerFont(name, f); return name; } return fallback; };
  const EN = reg('en', 'LiberationSans-Regular.ttf', 'Helvetica');
  const BOLD = reg('en-bold', 'LiberationSans-Bold.ttf', 'Helvetica-Bold');
  const AR = reg('ar', 'NotoSansArabic_400Regular.ttf', '');
  const AR_BOLD = reg('ar-bold', 'NotoSansArabic_700Bold.ttf', '');
  const L = 48;
  const R = 595 - 48;
  type Opts = { bold?: boolean; color?: string; align?: 'left' | 'right'; width?: number };

  /** One line on the baseline `y`; shrinks to `width`. `x` is the right edge for 'right'. */
  const text = (t: string, x: number, y: number, size: number, o: Opts = {}) => {
    if (/[\u0600-\u06FF]/.test(t)) return arabic(t, x, y, size, o);
    doc.font(o.bold ? BOLD : EN).fontSize(size);
    while (o.width && size > 6 && doc.widthOfString(t) > o.width) doc.fontSize((size -= 0.25));
    doc.fillColor(o.color ?? INK).text(t, o.align === 'right' ? x - doc.widthOfString(t) : x, y, { lineBreak: false, baseline: 'alphabetic' });
  };
  const arabic = (t: string, x: number, y: number, size: number, o: Opts = {}) => {
    if (!AR || !AR_BOLD || !t.trim()) return;
    const words = t.trim().split(/\s+/);
    // Digits and Latin inside Arabic text keep the Latin font
    const font = (w: string) => doc.font(/[\u0600-\u06FF]/.test(w) ? (o.bold ? AR_BOLD : AR) : o.bold ? BOLD : EN).fontSize(size);
    font('ا');
    const space = doc.widthOfString(' ') * 1.1;
    const widths = words.map((w) => font(w).widthOfString(w));
    let right = o.align === 'right' ? x : x + widths.reduce((a, b) => a + b, 0) + space * (words.length - 1);
    words.forEach((w, i) => {
      right -= widths[i];
      font(w).fillColor(o.color ?? INK).text(w, right, y, { lineBreak: false, baseline: 'alphabetic' });
      right -= space;
    });
  };
  const line = (y: number, color = RULE) => doc.moveTo(L, y).lineTo(R, y).lineWidth(0.75).strokeColor(color).stroke();

  for (const s of input.slips) {
    doc.addPage();
    const logo = localImage(input.company.logoUrl);
    let nameX = L;
    if (logo) {
      try { doc.image(logo, L, 40, { fit: [90, 40] }); nameX = L + 104; } catch { /* an image pdfkit can't read: names only */ }
    }
    text(input.company.nameEn, nameX, 56, 12, { bold: true, width: 230 });
    if (input.company.crNumber) text(`C.R. ${input.company.crNumber}`, nameX, 71, 8.5, { color: MUTED });
    if (input.company.nameAr) arabic(input.company.nameAr, R, 56, 12, { bold: true, align: 'right' });
    line(92, INK);

    text('Payslip', L, 122, 20, { bold: true });
    arabic('قسيمة الراتب', R, 122, 20, { bold: true, align: 'right' });
    text(input.month.en, L, 140, 11, { color: MUTED });
    arabic(input.month.ar, R, 140, 11, { align: 'right', color: MUTED });

    let y = 172;
    const mid = (L + R) / 2;
    const facts: [string, string, string | null][] = [
      ['Name', 'الاسم', s.name], ['Employee no.', 'الرقم الوظيفي', s.code], ['Job', 'الوظيفة', s.job], ['Department', 'القسم', s.department],
      ['Iqama / ID', 'رقم الهوية', s.idNumber], ['Days paid', 'أيام العمل', String(s.daysPaid)],
      ['Paid by', 'طريقة الدفع', s.payMethod === 'Cash' ? 'Cash' : [s.bank, s.iban].filter(Boolean).join(' · ') || 'Bank transfer'], ['Paid on', 'تاريخ الدفع', s.paidOn],
    ];
    if (s.nameAr) arabic(s.nameAr, R, y, 11, { bold: true, align: 'right' });
    for (const [en, ar, value] of facts) {
      if (!value) continue;
      text(en, L, y, 9, { color: MUTED });
      arabic(ar, L + 142, y, 9, { color: MUTED, align: 'right' });
      text(value, L + 156, y, 10, { bold: en === 'Name', width: en === 'Name' && s.nameAr ? 190 : R - L - 160 });
      y += 17;
    }

    const table = (title: string, titleAr: string, rows: [string, string, number, string?][], total: [string, string, number]) => {
      y += 16;
      doc.rect(L, y - 13, R - L, 20).fill('#F4F5F7');
      text(title, L + 8, y + 1, 10, { bold: true });
      arabic(titleAr, mid + 20, y + 1, 10, { bold: true, align: 'right' });
      text(input.currency, R - 8, y + 1, 9, { align: 'right', color: MUTED });
      y += 24;
      for (const [en, ar, amount, detail] of rows) {
        text(en, L + 8, y, 10);
        arabic(ar, mid + 20, y, 10, { align: 'right' });
        text(money(amount), R - 8, y, 10, { align: 'right' });
        if (detail) { y += 12; text(detail, L + 8, y, 8.5, { color: MUTED }); }
        y += 8;
        line(y, '#ECEDF0');
        y += 13;
      }
      text(total[0], L + 8, y + 2, 10, { bold: true });
      arabic(total[1], mid + 20, y + 2, 10, { bold: true, align: 'right' });
      text(money(total[2]), R - 8, y + 2, 10, { bold: true, align: 'right' });
      y += 14;
    };
    const earned = s.earnings.filter((r) => r[2] > 0);
    const taken = s.deductions.filter((r) => r[2] > 0);
    const sum = (rows: [string, string, number, string?][]) => rows.reduce((t, r) => t + r[2], 0);
    table('Pay', 'المستحقات', earned, ['Total pay', 'إجمالي المستحقات', sum(earned)]);
    if (taken.length) table('Deductions', 'الاستقطاعات', taken, ['Total deductions', 'إجمالي الاستقطاعات', sum(taken)]);

    y += 14;
    doc.rect(L, y, R - L, 40).fill(INK);
    text('Net pay', L + 12, y + 25, 13, { bold: true, color: '#FFFFFF' });
    arabic('صافي الراتب', mid + 20, y + 25, 13, { bold: true, align: 'right', color: '#FFFFFF' });
    text(`${input.currency} ${money(s.net)}`, R - 12, y + 26, 15, { bold: true, align: 'right', color: '#FFFFFF' });
    y += 64;
    if (s.note) { text('Note', L, y, 9, { color: MUTED }); text(s.note, L + 40, y, 9.5, { width: R - L - 40 }); y += 24; }

    y = Math.max(y + 44, 700);
    for (const [x, en, ar] of [[L, 'Employee signature', 'توقيع الموظف'], [R - 200, 'For the company', 'عن الشركة']] as const) {
      doc.moveTo(x, y).lineTo(x + 200, y).lineWidth(0.75).strokeColor(INK).stroke();
      text(en, x, y + 14, 9, { color: MUTED });
      arabic(ar, x + 200, y + 14, 9, { align: 'right', color: MUTED });
    }
    text(`${input.ref}${s.code ? ` · ${s.code}` : ''}`, L, 806, 8, { color: MUTED });
  }
  doc.end();
}
