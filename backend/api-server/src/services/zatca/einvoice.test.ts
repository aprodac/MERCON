import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { certificateInfo, invoiceHash, signDocument } from './signing';
import { FIRST_PIH, buildUbl, documentTotals, type ZatcaDocument } from './ubl';
import { buyerAddressGaps, samplePassed, sendsRealDocuments, submitCreditNoteToZatca, submitInvoiceToZatca } from './einvoicing';
import { prisma } from '../../db';

// ZATCA developer-portal test certificate (the one every sandbox onboarding gets; no secret in it)
const TOKEN = fs.readFileSync(path.resolve(__dirname, '../../../test-fixtures/zatca/sandbox-certificate.txt'), 'utf8').trim();
const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'secp256k1' });
const KEY = privateKey.export({ type: 'sec1', format: 'pem' }).toString();

const doc = (over: Partial<ZatcaDocument> = {}): ZatcaDocument => ({
  kind: 'invoice', simplified: false, number: 'INV-0001', uuid: '3cf5ee18-ee25-44ea-a444-2c37ba7f28be', issuedAt: new Date('2026-07-27T18:35:35Z'),
  currency: 'SAR', icv: 1, previousHash: FIRST_PIH,
  seller: { name: 'شركة ميركون & شركاه', vatNumber: '312709215800003', otherId: { scheme: 'CRN', value: '1009152862' }, address: { street: 'Ibn Al Ameed', building: '4326', district: 'Al Sulay', city: 'Riyadh', postalCode: '14266', country: 'SA' } },
  buyer: { name: 'Jingdong <KSA>', vatNumber: '311248200600003', address: { street: 'Alfareha', building: '1234', district: 'Al Bariyah', city: 'Riyadh', postalCode: '14341', country: 'SA' } },
  lines: [
    { name: '10 TON RUH TO JED', quantity: 1, price: 1600, net: 1600, taxPercent: 15, tax: 240 },
    { name: 'Waiting charge', quantity: 3, price: 75, net: 202.5, taxPercent: 15, tax: 30.38 },
  ],
  ...over,
});

describe('test connections never touch real documents', () => {
  test('only an active Production connection sends', () => {
    assert.equal(sendsRealDocuments({ status: 'Active', environment: 'Production' }), true);
    assert.equal(sendsRealDocuments({ status: 'ComplianceChecked', environment: 'Production' }), false);
    assert.equal(sendsRealDocuments({ status: 'Active', environment: 'Simulation' }), false);
    assert.equal(sendsRealDocuments({ status: 'Active', environment: 'Sandbox' }), false);
  });
  for (const environment of ['Sandbox', 'Simulation', 'Production'] as const) {
    test(`${environment}, active: documents are ${environment === 'Production' ? 'picked up' : 'left alone'}`, async (t) => {
      let reads = 0;
      const read = async () => { reads += 1; throw new Error('document read'); };
      const stub = (model: object, name: string, value: unknown) => {
        const before = (model as any)[name];
        (model as any)[name] = value;
        t.after(() => { (model as any)[name] = before; });
      };
      stub(prisma.zatcaConfig, 'findUnique', async () => ({ status: 'Active', environment }));
      stub(prisma.invoice, 'findUniqueOrThrow', read);
      stub(prisma.creditNote, 'findUniqueOrThrow', read);
      if (environment === 'Production') {
        await assert.rejects(submitInvoiceToZatca('x'), /document read/);
        await assert.rejects(submitCreditNoteToZatca('x'), /document read/);
        assert.equal(reads, 2);
      } else {
        assert.equal(await submitInvoiceToZatca('x'), null);
        assert.equal(await submitCreditNoteToZatca('x'), null);
        assert.equal(reads, 0);
      }
    });
  }
});

describe('compliance samples', () => {
  const answer = (status: string | null, ...errors: { code?: string; message?: string }[]) => ({
    httpStatus: errors.length ? 400 : 200, status, clearedInvoice: null,
    validation: { status: errors.length ? 'ERROR' : 'PASS', infoMessages: [], warningMessages: [], errorMessages: errors },
  });
  const done = { code: 'Submitted before', message: 'Compliance check already completed for STANDARD.' };
  const hashing = { code: 'signed-properties-hashing', message: "Invalid signed properties hashing, SignedProperties with id='xadesSignedProperties'" };
  test('accepted now, or on an earlier run: passed', () => {
    assert.equal(samplePassed(answer('CLEARED')), true);
    assert.equal(samplePassed(answer('REPORTED')), true);
    assert.equal(samplePassed(answer('NOT_CLEARED', done)), true);
    assert.equal(samplePassed(answer(null, done)), true);
  });
  test('any real error, or no answer: failed', () => {
    assert.equal(samplePassed(answer('NOT_REPORTED', hashing)), false);
    assert.equal(samplePassed(answer('NOT_CLEARED', done, hashing)), false);
    assert.equal(samplePassed({ httpStatus: 400, status: null, validation: null, clearedInvoice: null }), false);
  });
});

describe('ZATCA UBL document', () => {
  test('totals: VAT per category is taxable × rate, rounded once', () => {
    const t = documentTotals(doc().lines);
    assert.deepEqual([t.lineTotal, t.tax, t.taxInclusive], [1802.5, 270.38, 2072.88]);
  });
  test('canonical form: no self-closing tags, escaped text, Riyadh issue time', () => {
    const p = buildUbl(doc());
    const xml = p.head + p.afterExtensions + p.rest;
    assert.ok(!/\/>/.test(xml));
    assert.ok(xml.includes('<cbc:RegistrationName>Jingdong &lt;KSA&gt;</cbc:RegistrationName>'));
    assert.ok(xml.includes('<cbc:IssueDate>2026-07-27</cbc:IssueDate><cbc:IssueTime>21:35:35</cbc:IssueTime>'));
    assert.ok(xml.includes('<cbc:InvoiceTypeCode name="0100000">388</cbc:InvoiceTypeCode>'));
  });
  test('credit notes carry the original invoice and the reason', () => {
    const p = buildUbl(doc({ kind: 'credit', billingReference: 'INV-0001', reason: 'Price correction' }));
    const xml = p.afterExtensions + p.rest;
    assert.ok(xml.includes('<cbc:InvoiceTypeCode name="0100000">381</cbc:InvoiceTypeCode>'));
    assert.ok(xml.includes('<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>INV-0001</cbc:ID>'));
    assert.ok(xml.includes('<cbc:InstructionNote>Price correction</cbc:InstructionNote>'));
  });
  test('a discounted line has a price allowance and the net unit price', () => {
    const p = buildUbl(doc({ lines: [{ name: 'X', quantity: 3, price: 75, net: 202.5, taxPercent: 15, tax: 30.38 }] }));
    assert.ok(p.rest.includes('<cbc:PriceAmount currencyID="SAR">67.50</cbc:PriceAmount><cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator>'));
  });
});

describe('ZATCA signing', () => {
  test('the hash leaves out the signature block, cac:Signature and the QR', () => {
    const s = signDocument(doc(), { binarySecurityToken: TOKEN, privateKeyPem: KEY });
    const pure = s.xml.replace(/<ext:UBLExtensions>[\s\S]*?<\/ext:UBLExtensions>/, '').replace(/<cac:AdditionalDocumentReference><cbc:ID>QR<\/cbc:ID>.*?<\/cac:AdditionalDocumentReference>/, '').replace(/<cac:Signature>.*?<\/cac:Signature>/, '');
    assert.equal(invoiceHash(pure), s.hash);
  });
  test('the signature verifies over the hash with the signing key', () => {
    const s = signDocument(doc(), { binarySecurityToken: TOKEN, privateKeyPem: KEY });
    const sig = /<ds:SignatureValue>([^<]+)<\/ds:SignatureValue>/.exec(s.xml)![1];
    assert.ok(crypto.createVerify('sha256').update(Buffer.from(s.hash, 'base64')).verify(crypto.createPublicKey(KEY), Buffer.from(sig, 'base64')));
  });
  test('QR has tags 1–8 for a standard invoice and 9 (certificate signature) for a simplified one', () => {
    const tags = (qr: string) => { const b = Buffer.from(qr, 'base64'); const out: number[] = []; for (let i = 0; i < b.length; i += 2 + b[i + 1]) out.push(b[i]); return out; };
    assert.deepEqual(tags(signDocument(doc(), { binarySecurityToken: TOKEN, privateKeyPem: KEY }).qr), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.deepEqual(tags(signDocument(doc({ simplified: true, buyer: null }), { binarySecurityToken: TOKEN, privateKeyPem: KEY }).qr), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
  test('signed properties digest: matches the block in the document as ZATCA serialises it', () => {
    const { xml } = signDocument(doc({ simplified: true, buyer: null }), { binarySecurityToken: TOKEN, privateKeyPem: KEY });
    const embedded = /<xades:SignedProperties [\s\S]*<\/xades:SignedProperties>/.exec(xml)![0];
    // What ZATCA's (Java) serializer makes of it: whitespace kept, namespaces declared, empty element self-closed
    const serialised = embedded
      .replace('<xades:SignedProperties ', '<xades:SignedProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" ')
      .replace(/<ds:(\w+)/g, '<ds:$1 xmlns:ds="http://www.w3.org/2000/09/xmldsig#"')
      .replace('></ds:DigestMethod>', '/>');
    assert.ok(serialised.includes('Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>\n'));
    assert.ok(serialised.includes('\n                                    <xades:SignedSignatureProperties>\n'));
    const digest = Buffer.from(crypto.createHash('sha256').update(serialised).digest('hex')).toString('base64');
    const sent = /URI="#xadesSignedProperties">.*?<ds:DigestValue>([^<]+)</.exec(xml)![1];
    assert.equal(sent, digest);
  });
  test('certificate details: issuer, decimal serial, SHA-256 hex digest', () => {
    const c = certificateInfo(TOKEN);
    assert.match(c.issuer, /^CN=/);
    assert.match(c.serial, /^\d+$/);
    assert.ok(c.signature.length > 60);
  });
});

describe('buyer address for B2B invoices (BR-KSA-63)', () => {
  test('lists what is missing', () => {
    assert.deepEqual(buyerAddressGaps({ street_name: 'A', building_number: null, district: null, city: 'Riyadh', postal_code: '123' }), ['building number', 'district', '5-digit postal code']);
  });
});
