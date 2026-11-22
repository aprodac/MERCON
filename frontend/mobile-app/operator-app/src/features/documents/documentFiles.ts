/**
 * Getting a document's file onto the phone, for the in-app viewer and for
 * sending. Files are kept in the app's cache under the document (or file) id,
 * so opening or sending the same one again needs no new download.
 *
 * Links to private documents are signed and expire after an hour; a refused
 * download (403 page) is deleted at once, so it is never shown or sent as the
 * document.
 */
import { resolveMediaUrl } from '@mercon/mobile-shared/lib/media';

export type DocKind = 'pdf' | 'image' | 'unknown';

const IMAGE_EXT = /\.(jpe?g|png|webp|heic|heif|gif)(?:\?|#|$)/i;
const PDF_EXT = /\.pdf(?:\?|#|$)/i;

/** What a file is, from its type when the server gave one, else from its name. */
export function docKind(url: string | null | undefined, mime?: string | null): DocKind {
  if (mime) {
    if (/pdf/i.test(mime)) return 'pdf';
    if (/^image\//i.test(mime)) return 'image';
  }
  if (!url) return 'unknown';
  if (PDF_EXT.test(url)) return 'pdf';
  if (IMAGE_EXT.test(url)) return 'image';
  return 'unknown';
}

const extFor = (kind: DocKind, url: string): string => {
  if (kind === 'pdf') return 'pdf';
  const ext = IMAGE_EXT.exec(url)?.[1]?.toLowerCase();
  if (ext) return ext === 'jpeg' ? 'jpg' : ext;
  return kind === 'image' ? 'jpg' : 'bin';
};

export const mimeOfExt = (ext: string) =>
  ext === 'pdf' ? 'application/pdf' : ext === 'bin' ? 'application/octet-stream' : `image/${ext === 'jpg' ? 'jpeg' : ext}`;

export interface CachedFile { uri: string; ext: string; kind: DocKind; mime: string }

/** Downloads one file into the cache (or reuses the copy already there). */
export async function cacheDocument(id: string, rawUrl: string, mime?: string | null): Promise<CachedFile> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const FileSystem = require('expo-file-system/legacy');
  // A file already on the phone (one just picked to upload): nothing to download.
  if (/^(file|content):/i.test(rawUrl)) {
    const kind = docKind(rawUrl, mime);
    const k = kind === 'unknown' ? 'image' : kind;
    const ext = extFor(k, rawUrl);
    return { uri: rawUrl, ext, kind: k, mime: mime || mimeOfExt(ext) };
  }
  const url = resolveMediaUrl(rawUrl);
  if (!url) throw new Error('This document has no file');
  let kind = docKind(url, mime);
  const ext = extFor(kind, url);
  const safeId = id.replace(/[^A-Za-z0-9_-]/g, '');
  const target = `${FileSystem.cacheDirectory}document-${safeId}.${ext}`;

  const info = await FileSystem.getInfoAsync(target).catch(() => null);
  if (!info?.exists || !info.size) {
    const res = await FileSystem.downloadAsync(url, target);
    if (!res || (res.status && res.status >= 400)) {
      await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
      throw new Error(res?.status === 403
        ? 'The link to this document has expired. Pull down to refresh, then open it again.'
        : `Couldn’t download the document (HTTP ${res?.status ?? '?'})`);
    }
    if (kind === 'unknown') {
      const type = String(res.headers?.['Content-Type'] ?? res.headers?.['content-type'] ?? '');
      kind = docKind(null, type);
    }
  }
  // A file with no name to go by: a server-given type above, else assume a photo (what drivers send most).
  if (kind === 'unknown') kind = 'image';
  return { uri: target, ext, kind, mime: mime || mimeOfExt(kind === 'pdf' ? 'pdf' : ext) };
}

/** Opens the file in another app via the phone's sheet: Files, Drive, a PDF reader, WhatsApp, Print... */
export async function openWithOtherApp(file: CachedFile, title: string) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Sharing = require('expo-sharing');
  if (!(await Sharing.isAvailableAsync())) throw new Error('This phone can’t hand the file to another app');
  await Sharing.shareAsync(file.uri, {
    mimeType: file.kind === 'pdf' ? 'application/pdf' : file.mime,
    UTI: file.kind === 'pdf' ? 'com.adobe.pdf' : 'public.image',
    dialogTitle: title,
  });
}
