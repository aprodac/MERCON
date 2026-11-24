/**
 * Reads a receipt / supplier tax invoice photo with Gemini so the operator app can fill a new
 * expense from it: total, VAT inside it, who was paid, the date, the invoice number and a
 * category guess. The operator checks the figures before saving — nothing is saved here.
 *
 * Split in two so the parsing is testable without the model: `parseReceiptRead` turns the
 * model's JSON text into safe, typed fields (or nulls), `readReceipt` does the call.
 */
import fs from 'fs';
import path from 'path';
import { EXPENSE_CATEGORIES } from '@mercon/shared-types';
import { env } from '../config/env';
import { generateWithGemini, getLocalFilePathFromUrl } from './ocrService';

export const RECEIPT_READ_PROMPT = `This is a photo of a receipt or a supplier's tax invoice paid by a Saudi trucking company (fuel station, toll, parking, workshop, tyre shop, office supplies, rent, government fee, etc.). It may be in Arabic, English or both.

Read it and answer with JSON only, exactly these keys:
{
  "total_amount": number | null,      // the grand total paid, VAT included, in SAR (number only)
  "vat_amount": number | null,        // the VAT inside that total (ضريبة القيمة المضافة), null if none shown
  "vendor": string | null,            // the shop / company that was paid, as printed (English if both)
  "date": "YYYY-MM-DD" | null,        // the receipt / invoice date (Gregorian)
  "invoice_number": string | null,    // the receipt or invoice number
  "vendor_vat_number": string | null, // the seller's VAT registration number (15 digits, starts and ends with 3)
  "category": one of ${JSON.stringify(EXPENSE_CATEGORIES)} | null,
  "description": string | null        // 3-8 words: what was bought
}

Use null for anything you cannot read clearly. Never guess a number. Do not add keys or text outside the JSON.`;

export interface ReceiptRead {
  total_amount: number | null;
  vat_amount: number | null;
  vendor: string | null;
  date: string | null;
  invoice_number: string | null;
  vendor_vat_number: string | null;
  category: string | null;
  description: string | null;
}

const money = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v.replace(/[^0-9.]/g, '')) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n > 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : null;
};
const text = (v: unknown, max = 120): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
};

/** The model's answer → safe fields. Returns null when the text is not JSON at all. */
export function parseReceiptRead(raw: string, today = new Date()): ReceiptRead | null {
  let j: any;
  try {
    j = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, '').trim());
  } catch {
    return null;
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;

  const total = money(j.total_amount);
  let vat = money(j.vat_amount);
  // VAT inside a total can't be the whole total or more.
  if (vat != null && (total == null || vat >= total)) vat = null;

  // A date in the future (beyond tomorrow) or before 2000 is a misread.
  let date: string | null = null;
  if (typeof j.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(j.date)) {
    const t = Date.parse(`${j.date}T12:00:00Z`);
    if (Number.isFinite(t) && t <= today.getTime() + 2 * 86_400_000 && t >= Date.parse('2000-01-01')) date = j.date;
  }

  const vatNo = typeof j.vendor_vat_number === 'string' ? j.vendor_vat_number.replace(/\D/g, '') : '';
  const category = (EXPENSE_CATEGORIES as readonly string[]).includes(j.category) ? (j.category as string) : null;

  return {
    total_amount: total,
    vat_amount: vat,
    vendor: text(j.vendor),
    date,
    invoice_number: text(j.invoice_number, 40),
    vendor_vat_number: /^3\d{13}3$/.test(vatNo) ? vatNo : null,
    category,
    description: text(j.description, 80),
  };
}

const MIME: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.heic': 'image/heic', '.pdf': 'application/pdf' };

export class ReceiptReadError extends Error {
  constructor(message: string, public status: number, public code: string) { super(message); }
}

/** Reads an uploaded receipt (its /uploads URL, as returned by POST /upload). */
export async function readReceipt(fileUrl: string, userId: string | null): Promise<ReceiptRead> {
  if (!env.GEMINI_API_KEY) throw new ReceiptReadError('Receipt reading is not set up on this server (no AI key).', 503, 'AI_NOT_CONFIGURED');
  const file = getLocalFilePathFromUrl(fileUrl);
  if (!file || !fs.existsSync(file)) throw new ReceiptReadError('Couldn’t find that receipt photo. Take it again.', 404, 'FILE_NOT_FOUND');
  const mime = MIME[path.extname(file).toLowerCase()];
  if (!mime) throw new ReceiptReadError('Only photos (JPG, PNG, HEIC) or a PDF can be read.', 400, 'UNSUPPORTED_FILE');
  if (fs.statSync(file).size > 15 * 1024 * 1024) throw new ReceiptReadError('That file is too large to read (over 15 MB).', 400, 'FILE_TOO_LARGE');

  const { text: answer } = await generateWithGemini(env.GEMINI_API_KEY, {
    contents: [{ parts: [{ text: RECEIPT_READ_PROMPT }, { inline_data: { mime_type: mime, data: fs.readFileSync(file).toString('base64') } }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0 },
  }, { feature: 'receipt_read', source: 'read_button', userId });

  const read = parseReceiptRead(answer);
  if (!read) throw new ReceiptReadError('Couldn’t read this receipt. Type the figures instead.', 422, 'UNREADABLE');
  return read;
}
