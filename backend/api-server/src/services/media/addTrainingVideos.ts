/**
 * Adds videos made outside the app to the Learning page: a folder with the files and videos.json.
 * Each entry has the fields of the upload form plus a fixed `id` and its `file`; one already on the
 * page (same id) is left alone, so running it again changes nothing. A video comes before the ones
 * that are translations of it. Run by .github/workflows/add-training-videos.yml.
 */
import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { z } from 'zod';
import { prisma } from '../../db';
import { getUploadDir } from '../../middlewares/upload';
import { createLearningVideoBody } from '../../schemas';
import { prepareTrainingVideo } from './trainingVideo';

const entries = z.array(createLearningVideoBody.extend({ id: z.string().uuid(), file: z.string().regex(/^[\w-]+\.mp4$/) }));

export async function addTrainingVideos(folder: string): Promise<string[]> {
  const list = entries.parse(JSON.parse(await fs.readFile(path.join(folder, 'videos.json'), 'utf8')));
  const done: string[] = [];
  for (const { file, ...fields } of list) {
    const label = `${fields.title} (${fields.language})`;
    if (await prisma.learningVideo.findUnique({ where: { id: fields.id } })) {
      done.push(`Already there: ${label}`);
      continue;
    }
    const copy = path.join(getUploadDir(), `training-${randomUUID()}.mp4`);
    await fs.copyFile(path.join(folder, file), copy);
    let files = [copy];
    try {
      const ready = await prepareTrainingVideo(copy);
      files = [ready.file, ...(ready.thumbnail ? [ready.thumbnail] : [])];
      await prisma.learningVideo.create({
        data: {
          ...fields,
          video_url: `/uploads/${path.basename(ready.file)}`,
          thumbnail_url: ready.thumbnail && `/uploads/${path.basename(ready.thumbnail)}`,
          duration_seconds: ready.seconds,
          created_by: 'MERCON',
        },
      });
    } catch (err) {
      await Promise.all(files.map((f) => fs.rm(f, { force: true })));
      throw err;
    }
    done.push(`Added: ${label}`);
  }
  return done;
}
