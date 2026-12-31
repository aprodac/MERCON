import fs from 'fs/promises';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { logger } from '../../utils/logger';

const run = promisify(execFile);
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';

export class UnplayableVideo extends Error {}

export interface PreparedVideo {
  file: string;
  thumbnail: string | null;
  seconds: number;
}

/**
 * Readies an uploaded training video in place: checks browsers can play it, moves its index to the
 * front so it starts at once and people can skip to a step, and takes a picture for the lists.
 * Not re-encoded: the narrated screens must stay sharp. Without ffmpeg the file is kept as it came.
 */
export async function prepareTrainingVideo(file: string): Promise<PreparedVideo> {
  let probe: { format?: { duration?: string }; streams?: { codec_type: string; codec_name: string }[] };
  try {
    const { stdout } = await run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name', '-of', 'json', file], { timeout: 30_000 });
    probe = JSON.parse(stdout);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      logger.warn('[TrainingVideo] ffprobe not installed: no length or picture');
      return { file, thumbnail: null, seconds: 0 };
    }
    throw new UnplayableVideo('This file is not a video that can be read.');
  }
  // iPhones record HEVC by default, which many office browsers show as a black box.
  if (probe.streams?.find((s) => s.codec_type === 'video')?.codec_name !== 'h264') {
    throw new UnplayableVideo('Save the video as MP4 (H.264) and upload it again. Not every browser can play this one.');
  }
  const seconds = Math.round(Number(probe.format?.duration) || 0);
  const base = file.slice(0, file.length - path.extname(file).length);
  const ready = `${base}-ready.mp4`;
  const thumbnail = `${base}.jpg`;
  try {
    await run(FFMPEG, ['-y', '-v', 'error', '-i', file, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-movflags', '+faststart', ready], { timeout: 120_000 });
  } catch (err) {
    await fs.rm(ready, { force: true });
    logger.warn({ err }, '[TrainingVideo] Could not prepare the video');
    throw new UnplayableVideo('Save the video as MP4 (H.264 with AAC sound) and upload it again.');
  }
  await fs.rm(file, { force: true });
  try {
    // A few seconds in: past the title card's fade.
    await run(FFMPEG, ['-y', '-v', 'error', '-ss', String(Math.min(3, seconds / 2)), '-i', ready, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', thumbnail], { timeout: 30_000 });
    await fs.access(thumbnail);
    return { file: ready, thumbnail, seconds };
  } catch (err) {
    logger.warn({ err }, '[TrainingVideo] No picture for this video');
    await fs.rm(thumbnail, { force: true });
    return { file: ready, thumbnail: null, seconds };
  }
}
