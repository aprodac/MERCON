/**
 * Quotation files from the API (signed in as the operator), saved into the
 * app's cache and handed to the phone's share sheet — the operator picks
 * WhatsApp / email / Files. Same expo-sharing path as the reports page.
 *
 * - PDF: one quotation, or a company's rate sheet. Rates only, never driver pay.
 * - Excel: one company or every company (an "All companies" sheet + one sheet
 *   each), with or without driver pay.
 *
 * Rate sheets are POSTed with the ids in the body: hundreds of ids in the URL
 * went past the proxy's limit and failed with HTTP 414.
 */
import { api } from '@mercon/mobile-shared/lib/api';
import { reportError } from '@/features/reports/reportFiles';

/** One quotation (`id`), or a customer's rate sheet (all active, or just `ids`). */
export type QuotationPdfTarget = { id: string } | { customerId: string; ids?: string[] };

const XLSX = { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', uti: 'org.openxmlformats.spreadsheetml.sheet', ext: 'xlsx' };
const PDF = { mime: 'application/pdf', uti: 'com.adobe.pdf', ext: 'pdf' };

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toBase64(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  const out: string[] = [];
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out.push(B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < b.length ? B64[n & 63] : '='));
  }
  return out.join('');
}

async function fetchAndShare(request: () => Promise<{ data: unknown }>, kind: typeof PDF, fileName: string, dialogTitle: string) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const FileSystem = require('expo-file-system/legacy');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Sharing = require('expo-sharing');
  let data: ArrayBuffer;
  try {
    data = (await request()).data as ArrayBuffer;
  } catch (e) {
    throw new Error(reportError(e));
  }
  const safe = fileName.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'quotations';
  // A fresh name each time: rates change, and a cached old file must never be sent.
  const target = `${FileSystem.cacheDirectory}${safe}-${Date.now()}.${kind.ext}`;
  await FileSystem.writeAsStringAsync(target, toBase64(data), { encoding: FileSystem.EncodingType.Base64 });
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this phone');
  await Sharing.shareAsync(target, { mimeType: kind.mime, UTI: kind.uti, dialogTitle });
}

const opts = { responseType: 'arraybuffer' as const, timeout: 90_000 };

export async function shareQuotationPdf(target: QuotationPdfTarget, fileName: string): Promise<void> {
  await fetchAndShare(
    () => ('id' in target
      ? api.get(`/quotations/${encodeURIComponent(target.id)}/pdf`, opts)
      : api.post('/quotations/pdf', { customerId: target.customerId, ids: target.ids }, opts)),
    PDF, fileName, 'Send quotation',
  );
}

/** Excel of one company (`customerId`, optionally just `ids`) or every company (no `customerId`). */
export async function shareQuotationExcel(target: { customerId?: string; ids?: string[]; driverPay: boolean }, fileName: string): Promise<void> {
  await fetchAndShare(() => api.post('/quotations/export', target, opts), XLSX, fileName, 'Send quotations');
}

/** Any PDF the API makes (signed in), into the share sheet — e.g. a service quote (`/job-orders/quotes/:id/pdf`). */
export async function shareApiPdf(path: string, fileName: string, dialogTitle: string): Promise<void> {
  await fetchAndShare(() => api.get(path, opts), PDF, fileName, dialogTitle);
}
