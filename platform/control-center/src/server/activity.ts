import type { Prisma } from '@prisma/client';
import { prisma } from './db';

/** Everything staff do in the Control Center is recorded (Activity page, client Activity tab). */
export async function record(staffId: string | null | undefined, action: string, clientId?: string | null, detail?: Record<string, unknown>) {
  await prisma.activityLog.create({ data: { staffId: staffId ?? null, clientId: clientId ?? null, action, detail: (detail ?? undefined) as Prisma.InputJsonValue | undefined } })
    .catch((e) => console.error('[activity] could not record', action, e));
}
