/**
 * Receipt, payment and refund vouchers on the company's letterhead: the title bar and ruled boxes of
 * the tax invoice, who and what for, the amount in figures and words, and the signatures.
 */
import PDFDocument from 'pdfkit';
import { amountInWords } from '@mercon/shared-types';
import { MUTED, letterheadKit, num, type LetterheadCompany } from './letterheadKit';

export interface VoucherInput {
  titleEn: string;
  titleAr: string;
  number: string;
  date: string;
  /** Label and value rows, in order. Empty values are left out. */
  rows: [string, string | null | undefined][];
  amount: number;
  currency: string;
  /** Under the amount, e.g. "Includes VAT 15.00". */
  amountNote?: string | null;
  notes?: string | null;
  signatures: [string, string, string];
  voided?: boolean;
  /** Not paid yet: nothing to stamp. */
  unapproved?: boolean;
  company: LetterheadCompany;
}

export function renderVoucherPdf(input: VoucherInput, out: NodeJS.WritableStream) {
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `${input.titleEn} ${input.number}`, Author: input.company.nameEn } });
  doc.pipe(out);
  const kit = letterheadKit(doc, input.company);
  const { line, wrap, rule, box, drawRules } = kit;
  const L = 17;
  const R = doc.page.width - 17;
  const W = R - L;

  kit.header();
  kit.footer();
  if (input.voided) kit.watermark('VOID');

  let y = kit.headerH + 14;
  kit.titleBar(input.titleEn, input.titleAr, L, R, y);
  y += 24;

  const labelW = 130;
  const row = (label: string, value: string, bold = false) => {
    const lines = wrap(value, W - labelW - 16, 10, bold);
    const h = Math.max(24, lines.length * 13.5 + 10);
    box(L, y, W, h);
    rule(L + labelW, y, L + labelW, y + h);
    line(label, L + 8, y + 15.5, 9.6, { bold: true, width: labelW - 14 });
    lines.forEach((t, i) => line(t, L + labelW + 8, y + 15.5 + i * 13.5, 10, { bold, width: W - labelW - 16 }));
    y += h;
  };
  row('Voucher No.', input.number, true);
  row('Date', input.date, true);
  for (const [label, value] of input.rows) if (value) row(label, value);
  if (input.notes) row('Note', input.notes);

  y += 6;
  const noteH = input.amountNote ? 14 : 0;
  const words = wrap(amountInWords(input.amount, input.currency), W - labelW - 16, 9.4, false);
  const amountH = 34 + words.length * 13 + noteH;
  box(L, y, W, amountH);
  rule(L + labelW, y, L + labelW, y + amountH);
  line('Amount', L + 8, y + 22, 11, { bold: true });
  line(`${input.currency} ${num(input.amount)}`, L + labelW + 8, y + 23, 16, { bold: true });
  words.forEach((t, i) => line(t, L + labelW + 8, y + 39 + i * 13, 9.4));
  if (input.amountNote) line(input.amountNote, L + labelW + 8, y + 39 + words.length * 13, 8.6, { color: MUTED });
  y += amountH + 6;

  // Three boxes to sign in; the stamp goes with the approval
  const signH = 118;
  const each = W / 3;
  box(L, y, W, signH);
  input.signatures.forEach((s, i) => {
    if (i) rule(L + each * i, y, L + each * i, y + signH);
    line(s, L + each * i + 6, y + 14, 9.4, { bold: true, width: each - 12, align: 'center' });
  });
  const stamp = input.voided || input.unapproved ? null : kit.stamp();
  if (stamp) doc.image(stamp, L + each + (each - 90) / 2, y + 22, { fit: [90, 90], align: 'center', valign: 'center' });
  drawRules();
  doc.end();
}
