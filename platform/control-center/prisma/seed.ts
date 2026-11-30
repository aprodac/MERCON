/**
 * Control Center seed — staff accounts only (never clients: those are added in the app with their
 * real platform keys). Idempotent; never changes an existing account's password.
 *
 * - CC_OWNER_EMAIL + CC_OWNER_PASSWORD: the first Owner (created only when missing).
 * - prisma/staff.placeholder.json + CC_PLACEHOLDER_PASSWORD: stand-in Owner / Support / Engineer accounts
 *   until the real platform staff are named (plan decision 3). They are tagged "placeholder"; the Owner
 *   renames them or switches them off on the Staff page. Everyone sets their own password and an
 *   authenticator app at first sign-in.
 */
import { PrismaClient, type StaffRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import placeholders from './staff.placeholder.json';

const prisma = new PrismaClient({ datasources: { db: { url: process.env.CC_DATABASE_URL } } });

async function ensure(email: string, name: string, role: StaffRole, password: string, placeholder: boolean) {
  const e = email.trim().toLowerCase();
  if (await prisma.staffUser.findUnique({ where: { email: e } })) { console.log(`  · ${e} already there (left as it is)`); return; }
  await prisma.staffUser.create({ data: { email: e, name, role, placeholder, password_hash: await bcrypt.hash(password, 12), must_change_password: false } });
  console.log(`  ✓ ${role} ${e} created${placeholder ? ' (placeholder)' : ''}`);
}

async function main() {
  console.log('Seeding Control Center staff…');
  const ownerEmail = process.env.CC_OWNER_EMAIL?.trim(), ownerPassword = process.env.CC_OWNER_PASSWORD?.trim();
  if (ownerEmail && ownerPassword) await ensure(ownerEmail, 'Owner', 'Owner', ownerPassword, false);
  else console.log('  · CC_OWNER_EMAIL / CC_OWNER_PASSWORD not set: no owner created');
  const ph = process.env.CC_PLACEHOLDER_PASSWORD?.trim();
  if (ph) for (const p of placeholders as { name: string; email: string; role: StaffRole }[]) await ensure(p.email, p.name, p.role, ph, true);
  else console.log('  · CC_PLACEHOLDER_PASSWORD not set: no placeholder staff');
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
