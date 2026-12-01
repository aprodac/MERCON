/**
 * Customer-facing PDF of a service quote (Multi-service round 2, phase 3), in the same letterhead
 * as the lane quotation PDF (quotationPdf.ts): logo, legal name, VAT / CR, then the quote's number,
 * dates and customer, one row per service (what, how much, unit price, amount), subtotal, VAT and
 * total, then notes and terms. Costs and margins are never printed.
 */
import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import { quoteQtyText, type ServiceQuote } from '@mercon/shared-types';
import { getUploadDir } from '../../middlewares/upload';

const INK = '#3E3C3D';
const MUTED = '#6B6B76';
const BRAND = '#FA634E';
const LINE = '#E4E4E8';

function localImage(url: string | null): string | null {
  if (!url) return null;
  const m = /\/uploads\/(?:s\/\d+\/[A-Za-z0-9_-]+\/)?([A-Za-z0-9._~ -]+)$/.exec(url.split('?')[0]);
  if (!m || m[1].includes('..') || !/\.(png|jpe?g)$/i.test(m[1])) return null;
  for (const dir of [getUploadDir(), path.resolve(process.cwd(), 'uploads')]) {
    const file = path.join(dir, m[1]);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

const sar = (n: number) => `SAR ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (ymd: string | null) => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : null);
const UNIT: Record<string, string> = { Trip: 'per trip', Hour: 'per hour', Day: 'per day', Job: 'per job' };

export interface ServiceQuotePdfInput {
  settings: { companyLegalName: string; vatNumber: string | null; crNumber: string | null; logoUrl: string | null };
  quote: ServiceQuote;
  timezone: string;
}

/** Writes the PDF to `out` and ends it. */
export function renderServiceQuotePdf(input: ServiceQuotePdfInput, out: NodeJS.WritableStream) {
  const q = input.quote;
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Quote ${q.ref_id}`, Author: input.settings.companyLegalName } });
  doc.pipe(out);
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;

  // Letterhead
  const logo = localImage(input.settings.logoUrl);
  let y = doc.y;
  if (logo) { try { doc.image(logo, left, y, { fit: [90, 44] }); } catch { /* letterhead without it */ } }
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text(input.settings.companyLegalName, left, y, { width, align: 'right' });
  const ids = [input.settings.vatNumber && `VAT ${input.settings.vatNumber}`, input.settings.crNumber && `CR ${input.settings.crNumber}`].filter(Boolean).join('   ·   ');
  if (ids) doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(ids, left, doc.y + 2, { width, align: 'right' });
  y = Math.max(doc.y, y + (logo ? 48 : 16)) + 14;
  doc.moveTo(left, y).lineTo(left + width, y).lineWidth(2).strokeColor(BRAND).stroke();

  // Title block: quote no. and dates on the right, customer on the left
  const top = y + 16;
  doc.font('Helvetica-Bold').fontSize(20).fillColor(INK).text('Quotation', left, top);
  doc.font('Helvetica').fontSize(10).fillColor(MUTED).text('Prepared for', left, doc.y + 6);
  doc.font('Helvetica-Bold').fontSize(13).fillColor(INK).text(q.customer.name, { width: width * 0.55 });
  if (q.contact_name) doc.font('Helvetica').fontSize(10).fillColor(INK).text(`Attn: ${q.contact_name}`, { width: width * 0.55 });
  const leftEnd = doc.y;
  const facts: [string, string][] = [['Quote no.', q.ref_id], ['Date', day(q.quote_date) ?? ''], ...(q.valid_until ? [['Valid until', day(q.valid_until)!] as [string, string]] : [])];
  let fy = top + 4;
  for (const [k, v] of facts) {
    doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(k, left + width * 0.6, fy, { width: width * 0.18 });
    doc.font('Helvetica-Bold').fontSize(10).fillColor(INK).text(v, left + width * 0.78, fy, { width: width * 0.22, align: 'right' });
    fy += 16;
  }
  y = Math.max(leftEnd, fy) + 10;
  if (q.subject) { doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text(q.subject, left, y, { width }); y = doc.y + 6; }

  // Lines
  const cols = [
    { key: 'no', label: '#', w: 0.05 },
    { key: 'what', label: 'Service', w: 0.43 },
    { key: 'qty', label: 'Quantity', w: 0.18 },
    { key: 'price', label: 'Unit price', w: 0.16, right: true },
    { key: 'amount', label: 'Amount', w: 0.18, right: true },
  ].map((c) => ({ ...c, w: c.w * width }));
  const header = (t: number) => {
    doc.rect(left, t, width, 22).fill('#F4F4F5');
    let x = left;
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(MUTED);
    for (const c of cols) { doc.text(c.label.toUpperCase(), x + 6, t + 7, { width: c.w - 12, align: c.right ? 'right' : 'left', characterSpacing: 0.4 }); x += c.w; }
    return t + 22;
  };
  y = header(y + 8);
  for (const l of q.lines) {
    const what = [l.description, [l.service, l.site_name, l.vehicle_type].filter(Boolean).join(' · '), l.notes].filter(Boolean).join('\n');
    const cells: Record<string, string> = {
      no: String(l.line_no), what, qty: quoteQtyText(l),
      price: `${sar(l.unit_price)}\n${UNIT[l.rate_unit] ?? ''}`, amount: sar(l.amount),
    };
    doc.font('Helvetica').fontSize(9.5);
    const h = Math.max(...cols.map((c) => doc.heightOfString(cells[c.key], { width: c.w - 12 }))) + 14;
    if (y + h > bottom() - 30) { doc.addPage(); y = header(doc.page.margins.top); }
    let x = left;
    for (const c of cols) {
      if (c.key === 'what') {
        // The service in bold, what kind / where / notes under it in muted type.
        doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text(l.description, x + 6, y + 7, { width: c.w - 12 });
        const rest = cells.what.split('\n').slice(1).join('\n');
        if (rest) doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(rest, x + 6, doc.y, { width: c.w - 12 });
      } else {
        doc.font(c.key === 'amount' ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5).fillColor(c.key === 'no' ? MUTED : INK)
          .text(cells[c.key], x + 6, y + 7, { width: c.w - 12, align: c.right ? 'right' : 'left' });
      }
      x += c.w;
    }
    y += h;
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.6).strokeColor(LINE).stroke();
  }

  // Totals
  if (y + 80 > bottom()) { doc.addPage(); y = doc.page.margins.top; }
  y += 10;
  const totals: [string, string, boolean][] = [['Subtotal', sar(q.subtotal), false], [`VAT ${q.tax_rate}%`, sar(q.tax_amount), false], ['Total', sar(q.total_amount), true]];
  for (const [k, v, strong] of totals) {
    doc.font(strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(strong ? 12 : 10).fillColor(strong ? INK : MUTED).text(k, left + width * 0.55, y, { width: width * 0.2 });
    doc.font('Helvetica-Bold').fontSize(strong ? 12 : 10).fillColor(INK).text(v, left + width * 0.75, y, { width: width * 0.25, align: 'right' });
    y += strong ? 20 : 16;
  }

  // Notes and terms
  for (const [title, body] of [['Notes', q.notes], ['Terms', q.terms]] as const) {
    if (!body) continue;
    if (y + 50 > bottom()) { doc.addPage(); y = doc.page.margins.top; }
    doc.font('Helvetica-Bold').fontSize(10).fillColor(INK).text(title, left, y + 10);
    doc.font('Helvetica').fontSize(9.5).fillColor(INK).text(body, left, doc.y + 4, { width });
    y = doc.y;
  }
  doc.end();
}
