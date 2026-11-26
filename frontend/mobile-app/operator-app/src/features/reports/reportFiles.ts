/**
 * Downloads a report as .xlsx (signed in as the operator) into the app's cache and opens the
 * share sheet — WhatsApp, Files, email. View and download only: nothing here changes data
 * (#9849: "no need to edit anything, just extract the reports"). Same expo-sharing path as the
 * quotation PDF.
 */
import { getApiUrl, api, ensureAuthToken } from '@mercon/mobile-shared/lib/api';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const UTI = 'org.openxmlformats.spreadsheetml.sheet';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = () => require('expo-file-system/legacy');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const sharing = () => require('expo-sharing');

const safeName = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-|-$/g, '') || 'report';

async function share(uri: string) {
  const Sharing = sharing();
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this phone');
  await Sharing.shareAsync(uri, { mimeType: XLSX, UTI, dialogTitle: 'Send report' });
}

/** A GET report endpoint (e.g. /reports/delays/transit/export) with its query. */
export async function shareReportGet(path: string, params: Record<string, string | undefined>, fileName: string): Promise<void> {
  const FileSystem = fs();
  const qs = Object.entries(params).filter(([, v]) => v).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v!)}`).join('&');
  const url = `${(getApiUrl() || '').replace(/\/$/, '')}${path}${qs ? `?${qs}` : ''}`;
  const token = await ensureAuthToken();
  // A fresh name each time, so an old copy is never the one sent.
  const target = `${FileSystem.cacheDirectory}${safeName(fileName)}-${Date.now()}.xlsx`;
  const res = await FileSystem.downloadAsync(url, target, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res || (res.status && res.status >= 400)) throw new Error(`Could not make the Excel file (HTTP ${res?.status ?? '?'})`);
  await share(res.uri);
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toBase64(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < b.length ? B64[n & 63] : '=');
  }
  return out;
}

/**
 * What went wrong, in words an operator can act on. A file request's error body arrives as raw
 * bytes (responseType arraybuffer), so the server's JSON message is decoded from it here.
 */
export function reportError(e: any): string {
  const status: number | undefined = e?.response?.status;
  let message = '';
  const data = e?.response?.data;
  try {
    const text = data instanceof ArrayBuffer ? String.fromCharCode(...new Uint8Array(data)) : typeof data === 'string' ? data : '';
    const body = text ? JSON.parse(text) : data;
    message = body?.error?.message ?? '';
  } catch { /* not JSON */ }
  if (message) return message;
  if (status === 401) return 'Signed out — log in again';
  if (status === 403) return 'Excel exports are switched off for this account (Settings › Modules on the web)';
  if (!status) return e?.message?.includes('Network') ? 'No connection — try again' : e?.message || 'Couldn’t make the file';
  return `Couldn’t make the file (error ${status})`;
}

/** A POST report endpoint (customer sheets: /report-templates/:id/generate) with its body. */
export async function shareReportPost(path: string, body: object, fileName: string): Promise<void> {
  const FileSystem = fs();
  const res = await api.post(path, body, { responseType: 'arraybuffer', timeout: 90_000 });
  const target = `${FileSystem.cacheDirectory}${safeName(fileName)}-${Date.now()}.xlsx`;
  await FileSystem.writeAsStringAsync(target, toBase64(res.data as ArrayBuffer), { encoding: FileSystem.EncodingType.Base64 });
  await share(target);
}
