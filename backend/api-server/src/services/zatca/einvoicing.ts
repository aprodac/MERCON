/**
 * ZATCA Phase 2 e-invoicing on top of the onboarding in ./onboarding:
 *
 * - Compliance checks (onboarding step 3): one signed sample of every document type the
 *   certificate covers is sent to ZATCA's compliance API with the compliance certificate. All
 *   passing moves the connection to ComplianceChecked, which unlocks the production certificate.
 * - Invoices and credit notes, once the connection is Active in Production: each document is signed and sent
 *   before it is issued — standard (B2B, customer has a VAT number) to clearance, simplified (B2C)
 *   to reporting. ZATCA's answer is stored on the document; a rejection leaves an invoice a draft.
 *
 * Every accepted document takes the next invoice counter (ICV) and chains to the previous
 * document's hash (PIH); both live on ZatcaConfig and are advanced under a row lock, so two
 * invoices issued at the same moment can't take the same number.
 */
import crypto from 'crypto';
import { Prisma, type Customer, type ZatcaConfig } from '@prisma/client';
import { loadPrintedRows } from '../invoiceRows';
import type { PrintedRow } from '../../utils/invoiceRows';
import { prisma } from '../../db';
import { openSecret } from '../secrets/secretBox';
import { signDocument, qrFromXml } from './signing';
import { FIRST_PIH, type ZatcaDocKind, type ZatcaDocument, type ZatcaLine, type ZatcaParty } from './ubl';
import { submitClearance, submitComplianceInvoice, submitReporting, type ZatcaSubmission } from './zatcaApi';
import type { ZatcaEnvironmentKey } from './csr';

export class ZatcaRejectedError extends Error {
  constructor(message: string, public readonly messages: string[]) {
    super(message);
    this.name = 'ZatcaRejectedError';
  }
}

const SINGLETON = 'singleton';

/* ───────── Parties ───────── */

export function sellerParty(c: ZatcaConfig): ZatcaParty {
  return {
    name: c.sellerNameAr || c.sellerNameEn || '',
    vatNumber: c.vatNumber,
    otherId: c.crNumber ? { scheme: 'CRN', value: c.crNumber } : null,
    address: {
      street: c.streetName ?? '', building: c.buildingNumber ?? '', district: c.district ?? '', city: c.city ?? '',
      postalCode: c.postalCode ?? '', additionalNumber: c.additionalNumber, country: 'SA',
    },
  };
}

export function buyerParty(c: Pick<Customer, 'name' | 'vat_number' | 'cr_number' | 'building_number' | 'street_name' | 'district' | 'city' | 'postal_code'>): ZatcaParty {
  return {
    name: c.name,
    vatNumber: c.vat_number || null,
    otherId: !c.vat_number && c.cr_number ? { scheme: 'CRN', value: c.cr_number } : null,
    address: {
      street: c.street_name ?? '', building: c.building_number ?? '', district: c.district ?? '', city: c.city ?? '',
      postalCode: c.postal_code ?? '', country: 'SA',
    },
  };
}

/** What's missing for a standard (B2B) invoice to this customer to pass without warnings. */
export function buyerAddressGaps(c: Pick<Customer, 'building_number' | 'street_name' | 'district' | 'city' | 'postal_code'>): string[] {
  const gaps: string[] = [];
  if (!c.street_name) gaps.push('street');
  if (!c.building_number) gaps.push('building number');
  if (!c.district) gaps.push('district');
  if (!c.city) gaps.push('city');
  if (!c.postal_code || !/^\d{5}$/.test(c.postal_code)) gaps.push('5-digit postal code');
  return gaps;
}

/** The certificate to sign live documents with: production once Active. */
function liveCertificate(c: ZatcaConfig) {
  if (!c.productionCertificate || !c.productionSecretEnc || !c.privateKeyEnc) throw new Error('ZATCA production certificate missing');
  return { token: c.productionCertificate, secret: openSecret(c.productionSecretEnc), privateKeyPem: openSecret(c.privateKeyEnc) };
}

const messagesOf = (s: ZatcaSubmission) => [
  ...(s.validation?.errorMessages ?? []).map((m) => `${m.code ?? 'ERROR'}: ${m.message}`),
  ...(s.validation?.warningMessages ?? []).map((m) => `${m.code ?? 'WARNING'}: ${m.message}`),
];
const accepted = (s: ZatcaSubmission) => s.status === 'CLEARED' || s.status === 'REPORTED';

/* ───────── Compliance checks ───────── */

/**
 * ZATCA takes each sample type once per compliance certificate. Sending one it has already accepted
 * comes back as an error, "Compliance check already completed for STANDARD." — that type is done,
 * so a re-run counts it as passed. Any other error next to it is still a failure.
 */
export const sampleAlreadyAccepted = (s: Pick<ZatcaSubmission, 'validation'>): boolean => {
  const errors = s.validation?.errorMessages ?? [];
  return errors.length > 0 && errors.every((m) => /compliance check already completed/i.test(m.message ?? ''));
};
/** Did ZATCA accept this sample, now or on an earlier run? */
export const samplePassed = (s: ZatcaSubmission): boolean =>
  (accepted(s) && s.validation?.status !== 'ERROR') || sampleAlreadyAccepted(s);

const SAMPLES: { documentType: string; kind: ZatcaDocKind; simplified: boolean }[] = [
  { documentType: 'Standard invoice', kind: 'invoice', simplified: false },
  { documentType: 'Standard credit note', kind: 'credit', simplified: false },
  { documentType: 'Standard debit note', kind: 'debit', simplified: false },
  { documentType: 'Simplified invoice', kind: 'invoice', simplified: true },
  { documentType: 'Simplified credit note', kind: 'credit', simplified: true },
  { documentType: 'Simplified debit note', kind: 'debit', simplified: true },
];

/** Signs one sample of every document type this certificate covers and sends them to ZATCA. */
export async function runComplianceChecks(userId?: string): Promise<ZatcaConfig> {
  const c = await prisma.zatcaConfig.findUniqueOrThrow({ where: { id: SINGLETON } });
  if (c.status !== 'ComplianceIssued' && c.status !== 'ComplianceChecked') {
    throw new ZatcaRejectedError(c.status === 'Active' ? 'Already live — the checks have passed.' : 'Connect with the OTP first.', []);
  }
  const cert = { token: c.complianceCertificate!, secret: openSecret(c.complianceSecretEnc!), privateKeyPem: openSecret(c.privateKeyEnc!) };
  const wanted = SAMPLES.filter((s) => (s.simplified ? c.invoiceTypes[1] === '1' : c.invoiceTypes[0] === '1'));
  const seller = sellerParty(c);
  const sampleBuyer: ZatcaParty = {
    name: 'Sample Customer Co.', vatNumber: '399999999900003',
    address: { street: 'King Fahd Road', building: '1234', district: 'Al Olaya', city: 'Riyadh', postalCode: '12211', country: 'SA' },
  };
  const lines: ZatcaLine[] = [{ name: 'Transport service', quantity: 1, price: 1000, net: 1000, taxPercent: 15, tax: 150 }];

  const results: { documentType: string; passed: boolean; messages?: string[] }[] = [];
  let pih = FIRST_PIH;
  for (const [i, s] of wanted.entries()) {
    const doc: ZatcaDocument = {
      kind: s.kind, simplified: s.simplified, number: `CHK-${i + 1}`, uuid: crypto.randomUUID(), issuedAt: new Date(), currency: 'SAR',
      icv: i + 1, previousHash: pih, billingReference: s.kind === 'invoice' ? null : 'CHK-1', reason: s.kind === 'invoice' ? null : 'Correction of the sample invoice',
      seller, buyer: s.simplified ? null : sampleBuyer, lines,
    };
    try {
      const signed = signDocument(doc, { binarySecurityToken: cert.token, privateKeyPem: cert.privateKeyPem });
      const r = await submitComplianceInvoice(c.environment as ZatcaEnvironmentKey, cert, signed.xml, signed.hash, signed.uuid);
      const passed = samplePassed(r);
      results.push({ documentType: s.documentType, passed, messages: messagesOf(r) });
      pih = signed.hash;
    } catch (err) {
      results.push({ documentType: s.documentType, passed: false, messages: [(err as Error).message] });
    }
  }
  const allPassed = results.length > 0 && results.every((r) => r.passed);
  const failed = results.filter((r) => !r.passed);
  return prisma.zatcaConfig.update({
    where: { id: SINGLETON },
    data: {
      complianceChecks: results as unknown as Prisma.InputJsonValue,
      status: allPassed ? 'ComplianceChecked' : 'ComplianceIssued',
      lastError: allPassed ? null : `Compliance checks failed: ${failed.map((f) => `${f.documentType} — ${(f.messages ?? []).join('; ')}`).join(' | ')}`.slice(0, 1000),
      lastErrorAt: allPassed ? null : new Date(),
      updated_by: userId ?? null,
    },
  });
}

/* ───────── Live documents ───────── */

/**
 * Only a Production connection may touch real documents. Sandbox and Simulation also end up
 * Active, but an invoice cleared there would be locked here and never reach the real ZATCA.
 */
export const sendsRealDocuments = (c: Pick<ZatcaConfig, 'status' | 'environment'>): boolean =>
  c.status === 'Active' && c.environment === 'Production';

/** The connection, when e-invoicing is live (production certificate, Production environment). */
export async function zatcaLive(): Promise<ZatcaConfig | null> {
  const c = await prisma.zatcaConfig.findUnique({ where: { id: SINGLETON } });
  return c && sendsRealDocuments(c) ? c : null;
}

interface Outcome { uuid: string; icv: number; hash: string; status: string; qr: string; xml: string; messages: string[] }

/**
 * Takes the next ICV / PIH under a row lock, signs `build(icv, pih)`, sends it, and advances the
 * chain only when ZATCA accepted it.
 */
async function submitChained(build: (icv: number, pih: string, uuid: string) => ZatcaDocument): Promise<Outcome> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "ZatcaConfig" WHERE id = ${SINGLETON} FOR UPDATE`;
    const c = await tx.zatcaConfig.findUniqueOrThrow({ where: { id: SINGLETON } });
    if (!sendsRealDocuments(c)) throw new ZatcaRejectedError('ZATCA e-invoicing is not live on this server', []);
    const cert = liveCertificate(c);
    const icv = c.invoiceCounter + 1;
    const pih = c.previousInvoiceHash || FIRST_PIH;
    const doc = build(icv, pih, crypto.randomUUID());
    const signed = signDocument(doc, { binarySecurityToken: cert.token, privateKeyPem: cert.privateKeyPem });
    const r = doc.simplified
      ? await submitReporting(c.environment as ZatcaEnvironmentKey, cert, signed.xml, signed.hash, signed.uuid)
      : await submitClearance(c.environment as ZatcaEnvironmentKey, cert, signed.xml, signed.hash, signed.uuid);
    const messages = messagesOf(r);
    if (!accepted(r)) {
      throw new ZatcaRejectedError(`ZATCA rejected ${doc.number}: ${messages.join(' · ') || `HTTP ${r.httpStatus}`}`, messages);
    }
    // A cleared invoice comes back stamped by ZATCA, with ZATCA's QR: that is the legal copy.
    const xml = r.clearedInvoice ? Buffer.from(r.clearedInvoice, 'base64').toString('utf8') : signed.xml;
    await tx.zatcaConfig.update({ where: { id: SINGLETON }, data: { invoiceCounter: icv, previousInvoiceHash: signed.hash } });
    return { uuid: signed.uuid, icv, hash: signed.hash, status: r.status!, qr: qrFromXml(xml) ?? signed.qr, xml, messages };
  }, { timeout: 60_000, maxWait: 30_000 });
}

const zatcaFields = (o: Outcome) => ({
  zatca_uuid: o.uuid, zatca_icv: o.icv, zatca_hash: o.hash, zatca_status: o.status, zatca_qr: o.qr, zatca_xml: o.xml,
  zatca_messages: o.messages as unknown as Prisma.InputJsonValue, zatca_submitted_at: new Date(),
});

/** The rows on the printed invoice, so the e-invoice and the paper always say the same. */
function linesFrom(rows: PrintedRow[]): ZatcaLine[] {
  return rows.map((l) => ({ name: l.description, quantity: l.quantity, price: l.rate, net: l.amount, taxPercent: l.taxRate, tax: l.taxAmount }));
}

/**
 * Sends a draft invoice to ZATCA before it is issued. No-op when e-invoicing is not live or the
 * invoice is already cleared / reported (a retry after a local failure).
 */
export async function submitInvoiceToZatca(invoiceId: string): Promise<Outcome | null> {
  const live = await zatcaLive();
  if (!live) return null;
  const inv = await prisma.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: { customer: true, lines: { orderBy: { createdAt: 'asc' }, include: { trip: { select: { actual_end: true, actual_start: true, planned_start: true } } } } },
  });
  if (inv.zatca_status === 'CLEARED' || inv.zatca_status === 'REPORTED') return null;
  if ((inv.currency || 'SAR') !== 'SAR') throw new ZatcaRejectedError('ZATCA e-invoices are issued in SAR here; change the invoice currency to SAR.', []);
  // B2B when the customer has a VAT number (or the certificate covers standard invoices only)
  const simplified = !inv.customer.vat_number && live.invoiceTypes[1] === '1';
  if (!simplified && live.invoiceTypes[0] !== '1') throw new ZatcaRejectedError('This ZATCA certificate only covers simplified (B2C) invoices.', []);
  const supply = inv.lines.map((l) => l.trip?.actual_end ?? l.trip?.actual_start ?? l.trip?.planned_start).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0];

  const printed = await loadPrintedRows(inv.id);

  try {
    const outcome = await submitChained((icv, pih, uuid) => ({
      kind: 'invoice', simplified, number: inv.ref_id ?? inv.id.slice(0, 8), uuid, issuedAt: new Date(), supplyDate: supply ?? inv.invoice_date,
      currency: 'SAR', icv, previousHash: pih, purchaseOrder: inv.po_number, note: inv.notes,
      seller: sellerParty(live), buyer: buyerParty(inv.customer), lines: linesFrom(printed.rows),
    }));
    await prisma.invoice.update({ where: { id: inv.id }, data: zatcaFields(outcome) });
    return outcome;
  } catch (err) {
    if (err instanceof ZatcaRejectedError) {
      await prisma.invoice.update({ where: { id: inv.id }, data: { zatca_status: 'REJECTED', zatca_messages: err.messages as unknown as Prisma.InputJsonValue, zatca_submitted_at: new Date() } }).catch(() => undefined);
    }
    throw err;
  }
}

/** Sends an issued credit note to ZATCA (381, referencing its invoice). */
export async function submitCreditNoteToZatca(noteId: string): Promise<Outcome | null> {
  const live = await zatcaLive();
  if (!live) return null;
  const note = await prisma.creditNote.findUniqueOrThrow({ where: { id: noteId }, include: { lines: true, invoice: { include: { customer: true } } } });
  if (note.zatca_status === 'CLEARED' || note.zatca_status === 'REPORTED') return null;
  const inv = note.invoice;
  const simplified = inv.zatca_status === 'REPORTED' || (!inv.customer.vat_number && live.invoiceTypes[1] === '1');
  const lines: ZatcaLine[] = note.lines.map((l) => {
    const net = Number(l.amount);
    return { name: l.description, quantity: 1, price: net, net, taxPercent: Number(l.tax_rate), tax: Number(l.tax_amount) };
  });
  try {
    const outcome = await submitChained((icv, pih, uuid) => ({
      kind: 'credit', simplified, number: note.ref_id ?? note.id.slice(0, 8), uuid, issuedAt: new Date(), currency: 'SAR', icv, previousHash: pih,
      billingReference: inv.ref_id, reason: note.reason, seller: sellerParty(live), buyer: buyerParty(inv.customer), lines,
    }));
    await prisma.creditNote.update({ where: { id: note.id }, data: zatcaFields(outcome) });
    return outcome;
  } catch (err) {
    if (err instanceof ZatcaRejectedError) {
      await prisma.creditNote.update({ where: { id: note.id }, data: { zatca_status: 'REJECTED', zatca_messages: err.messages as unknown as Prisma.InputJsonValue, zatca_submitted_at: new Date() } }).catch(() => undefined);
    }
    throw err;
  }
}
