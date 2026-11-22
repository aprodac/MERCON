/**
 * Sends the actual document files (not links) through the phone's share
 * sheet, where the operator picks WhatsApp and the chat. Same approach as
 * trips/details/shareMedia.ts: react-native-share sends several files at
 * once; builds without it fall back to expo-sharing, which sends one.
 */
import { Platform, TurboModuleRegistry } from 'react-native';
import { cacheDocument } from './documentFiles';

export interface ShareableDocument { id: string; url: string }

const hasRNShare = (() => {
  try {
    return !!TurboModuleRegistry.get('RNShare');
  } catch {
    return false;
  }
})();

/** Downloads the files into the app's cache (reused on a second send). */
async function download(docs: ShareableDocument[]): Promise<{ uri: string; ext: string; mime: string }[]> {
  const out: { uri: string; ext: string; mime: string }[] = [];
  for (const d of docs) {
    if (!d.url) continue;
    const f = await cacheDocument(d.id, d.url);
    out.push({ uri: f.uri, ext: f.ext, mime: f.mime });
  }
  return out;
}

export async function shareDocumentFiles(docs: ShareableDocument[], caption: string): Promise<{ shared: number; onlyFirst: boolean; dismissed: boolean }> {
  const files = await download(docs);
  if (files.length === 0) throw new Error('No files to send');

  if (hasRNShare) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Share = require('react-native-share').default;
    const allImages = files.every((f) => f.ext !== 'pdf');
    const res = await Share.open({
      urls: files.map((f) => f.uri),
      message: caption,
      type: files.length === 1 ? files[0].mime : allImages ? 'image/*' : '*/*',
      failOnCancel: false,
      ...(Platform.OS === 'android' ? { title: 'Send on WhatsApp' } : {}),
    });
    const dismissed = !!res?.dismissedAction || res?.success === false;
    return { shared: dismissed ? 0 : files.length, onlyFirst: false, dismissed };
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Sharing = require('expo-sharing');
  await Sharing.shareAsync(files[0].uri, { mimeType: files[0].mime, dialogTitle: 'Send on WhatsApp' });
  return { shared: 1, onlyFirst: files.length > 1, dismissed: false };
}
