/** Shared by the feedback API and the TestFlight import (which must not load the controllers: they start the server). */
import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { prisma } from '../db';
import { getUploadDir } from '../middlewares/upload';

/** Re-encodes the pictures (a file that isn't one is refused) and only then writes them. */
export async function savePictures(files: Buffer[]): Promise<string[]> {
  const pictures = await Promise.all(
    files.map((f) =>
      sharp(f).rotate().resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' }).jpeg({ quality: 82 }).toBuffer(),
    ),
  );
  return Promise.all(
    pictures.map(async (buf) => {
      const name = `feedback-${randomUUID()}.jpg`;
      await fs.writeFile(path.join(getUploadDir(), name), buf);
      return `/uploads/${name}`;
    }),
  );
}

export const deletePictures = (urls: string[]) =>
  Promise.all(urls.map((u) => fs.unlink(path.join(getUploadDir(), path.basename(u))).catch(() => {})));

export const superAdminIds = async () =>
  (await prisma.user.findMany({ where: { isSuperAdmin: true, isActive: true, deletedAt: null }, select: { id: true } })).map((u) => u.id);
