/**
 * A driver's / truck's folder shows one document per type: the newest. The older copies stay as
 * its history. So deleting the current one has to take its older copies along — otherwise the
 * previous copy took its place and the deleted paper still read "Valid", with the old expiry
 * date (TestFlight 22 Dec, DRA-6455: "I deleted SASO plate and op card, and it showing valid").
 */
import fs from 'fs';
import path from 'path';
import { prisma } from '../db';
import { getUploadDir } from '../middlewares/upload';

interface Version { id: string; entity_type: string; entity_id: string | null; documentTypeId: string | null; createdAt: Date }

/** Owners whose folder has one slot per type (company papers of one type are separate papers). */
const FOLDER_OWNERS = ['Driver', 'Vehicle'];
const slotKey = (d: Pick<Version, 'entity_type' | 'entity_id' | 'documentTypeId'>) => `${d.entity_type}|${d.entity_id}|${d.documentTypeId}`;

/** `ids` plus the older copies of every one of them that is its slot's current document. Pure. */
export function withOlderCopies(ids: string[], live: Version[]): string[] {
  const picked = new Set(ids);
  const slots = new Map<string, Version[]>();
  for (const d of live) {
    if (!d.entity_id || !d.documentTypeId || !FOLDER_OWNERS.includes(d.entity_type)) continue;
    const k = slotKey(d);
    slots.set(k, [...(slots.get(k) ?? []), d]);
  }
  for (const versions of slots.values()) {
    const newest = versions.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
    // Deleting an old copy only deletes that copy; the current document stays.
    if (picked.has(newest.id)) for (const v of versions) picked.add(v.id);
  }
  return [...picked];
}

export async function idsWithOlderCopies(ids: string[]): Promise<string[]> {
  const select = { id: true, entity_type: true, entity_id: true, documentTypeId: true, createdAt: true } as const;
  const docs = await prisma.document.findMany({
    where: { id: { in: ids }, deletedAt: null, entity_type: { in: FOLDER_OWNERS }, documentTypeId: { not: null } }, select,
  });
  if (!docs.length) return ids;
  const live = await prisma.document.findMany({
    where: { deletedAt: null, OR: docs.map((d) => ({ entity_type: d.entity_type, entity_id: d.entity_id, documentTypeId: d.documentTypeId })) },
    select,
  });
  return withOlderCopies(ids, live);
}

/** Where /uploads/<file> is served from (index.ts). */
const uploadDirs = () => [...new Set([getUploadDir(), path.resolve(process.cwd(), 'uploads'), '/tmp/uploads'])];

async function onDisk(url: string): Promise<boolean> {
  const name = /^\/uploads\/([^/?#]+)$/.exec(url)?.[1];
  if (!name) return true; // inline picture or a file kept elsewhere: nothing to check here
  const file = path.basename(decodeURIComponent(name));
  for (const dir of uploadDirs()) {
    if (await fs.promises.access(path.join(dir, file)).then(() => true, () => false)) return true;
  }
  return false;
}

/**
 * The documents whose file is gone from the server: the record and its expiry date are there but
 * nothing opens (HTTP 404), so they can't count as valid. A document with any file left is fine.
 */
export async function documentsWithoutFile(docs: { id: string; file_url?: string | null; files?: { file_url: string }[] | null }[]): Promise<Set<string>> {
  const gone = new Set<string>();
  await Promise.all(docs.map(async (d) => {
    const urls = [d.file_url, ...(d.files ?? []).map((f) => f.file_url)].filter((u): u is string => !!u);
    if (!urls.length) return;
    const found = await Promise.all(urls.map((u) => onDisk(u).catch(() => true)));
    if (!found.some(Boolean)) gone.add(d.id);
  }));
  return gone;
}
