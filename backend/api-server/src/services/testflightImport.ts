/**
 * Adds TestFlight feedback and crashes to the Feedback list, each only once. Reads the folder that
 * .github/scripts/testflight-feedback.mjs writes (feedback.json, screenshots/, crash-logs/).
 */
import fs from 'fs/promises';
import path from 'path';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db';
import { deletePictures, savePictures, superAdminIds } from './feedbackPictures';

const APP_NAMES: Record<string, string> = { 'tech.merconapp.driver': 'Driver app', 'tech.mercon.operator': 'Operator app' };

const text = z.string().nullish();
const report = z.object({
  bundleId: z.string(),
  items: z.array(z.object({
    kind: z.enum(['screenshot', 'crash']),
    id: z.string().min(1),
    createdDate: z.string(),
    tester: z.string(),
    email: text, build: text, comment: text, device: text, os: text,
    files: z.array(z.string()),
  })),
});

/** The lines of a crash log that say what happened. */
export function crashSummary(log: string): string {
  const line = (name: string) => new RegExp(`^${name}:\\s*(.+)$`, 'm').exec(log)?.[1].trim();
  return ['Exception Type', 'Termination Reason', 'Triggered by Thread'].map((n) => [n, line(n)]).filter(([, v]) => v).map(([n, v]) => `${n}: ${v}`).join(' · ').slice(0, 500) || 'The app crashed';
}

export async function importTestflight(dir: string): Promise<{ added: number; known: number; failed: number }> {
  const { bundleId, items } = report.parse(JSON.parse(await fs.readFile(path.join(dir, 'feedback.json'), 'utf8')));
  const app = APP_NAMES[bundleId] ?? bundleId;
  const team = await superAdminIds();
  const result = { added: 0, known: 0, failed: 0 };

  // Oldest first, so the numbers follow the order they were sent in.
  for (const i of [...items].sort((a, b) => a.createdDate.localeCompare(b.createdDate))) {
    const external_id = `testflight:${i.id}`;
    if (await prisma.feedback.findUnique({ where: { external_id }, select: { id: true } })) { result.known += 1; continue; }
    let screenshots: string[] = [];
    try {
      const read = (f: string) => fs.readFile(path.join(dir, path.normalize(f).replace(/^(\.\.(\/|\\|$))+/, '')));
      let errors: Prisma.InputJsonValue | undefined;
      if (i.kind === 'crash') {
        const log = i.files[0] ? (await read(i.files[0])).toString('utf8') : '';
        errors = [{ at: new Date(i.createdDate).toISOString(), route: app, message: crashSummary(log) }];
      } else {
        screenshots = await savePictures(await Promise.all(i.files.map(read)));
      }
      // A tester with the same email as a MERCON login sees the replies and is asked "does it work now?".
      const user = i.email
        ? await prisma.user.findFirst({ where: { email: { equals: i.email, mode: 'insensitive' }, role: { in: ['Admin', 'Operator'] }, isActive: true, deletedAt: null }, select: { id: true, name: true } })
        : null;
      const message = i.comment?.trim() || (i.kind === 'crash' ? 'The app crashed.' : 'Screenshot without a comment.');
      const created_by = user?.name || i.tester;
      const item = await prisma.feedback.create({
        data: {
          external_id, message, screenshots, errors, created_by, created_by_id: user?.id,
          page_title: `${app}, TestFlight`,
          browser: [i.device, i.os && `iOS ${i.os}`, i.build && `build ${i.build}`].filter(Boolean).join(' · ') || null,
          createdAt: new Date(i.createdDate),
        },
      });
      result.added += 1;
      await prisma.notification.createMany({
        data: team.filter((id) => id !== user?.id).map((userId) => ({ userId, title: `Feedback #${item.number} from ${created_by} (TestFlight)`, message: message.slice(0, 140), type: 'System', entity_type: 'Feedback', entity_id: item.id })),
      });
    } catch (err) {
      await deletePictures(screenshots);
      // Added by another run at the same moment.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') { result.known += 1; continue; }
      // One unreadable item never stops the others; the next run tries it again.
      result.failed += 1;
      console.error(`Could not add TestFlight feedback ${i.id}:`, err instanceof Error ? err.message : err);
    }
  }
  return result;
}
