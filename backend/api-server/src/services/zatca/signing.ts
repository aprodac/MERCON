/**
 * Signs a ZATCA document (XAdES enveloped signature, ECDSA secp256k1 / SHA-256) and builds its
 * Phase-2 QR code, the way the Fatoora SDK does:
 *
 *   invoice hash      = base64( SHA-256( canonical XML without UBLExtensions, cac:Signature, QR ) )
 *   signature         = base64( ECDSA-SHA256( invoice hash bytes ) )
 *   certificate hash  = base64( hex( SHA-256( certificate base64 text ) ) )
 *   signed properties = base64( hex( SHA-256( canonical xades:SignedProperties ) ) )
 *   QR (TLV, base64)  = 1 seller · 2 VAT no · 3 time · 4 total · 5 VAT · 6 hash · 7 signature ·
 *                       8 public key · 9 certificate signature (simplified only)
 */
import crypto, { X509Certificate } from 'crypto';
import { buildUbl, documentTotals, el, escText, qrReference, riyadhDateTime, t, type ZatcaDocument } from './ubl';

export interface SigningCertificate {
  /** binarySecurityToken as ZATCA returns it (base64 of the certificate's base64 text). */
  binarySecurityToken: string;
  privateKeyPem: string;
}

export interface SignedDocument {
  xml: string;
  hash: string;
  qr: string;
  uuid: string;
}

/** The certificate's own base64 (the DER), from ZATCA's binarySecurityToken. */
export const certificateBase64 = (binarySecurityToken: string) => Buffer.from(binarySecurityToken, 'base64').toString('utf8').trim();

/* ───────── Minimal DER reading (certificate signature value) ───────── */

function readTlv(buf: Buffer, offset: number): { tag: number; start: number; end: number; next: number } {
  const tag = buf[offset];
  let len = buf[offset + 1];
  let start = offset + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = (len << 8) | buf[offset + 2 + i];
    start = offset + 2 + n;
  }
  return { tag, start, end: start + len, next: start + len };
}

/** Certificate ::= SEQUENCE { tbsCertificate, signatureAlgorithm, signatureValue BIT STRING } */
export function certificateSignature(der: Buffer): Buffer {
  const cert = readTlv(der, 0);
  const tbs = readTlv(der, cert.start);
  const alg = readTlv(der, tbs.next);
  const sig = readTlv(der, alg.next);
  if (sig.tag !== 0x03) throw new Error('Unexpected certificate layout');
  return der.subarray(sig.start + 1, sig.end); // skip the unused-bits byte
}

export function certificateInfo(binarySecurityToken: string) {
  const b64 = certificateBase64(binarySecurityToken);
  const der = Buffer.from(b64, 'base64');
  const x = new X509Certificate(der);
  return {
    base64: b64,
    // "CN=…, DC=…" in the order ZATCA expects (most specific first)
    issuer: x.issuer.split('\n').reverse().join(', '),
    serial: BigInt(`0x${x.serialNumber}`).toString(10),
    publicKeyDer: x.publicKey.export({ type: 'spki', format: 'der' }) as Buffer,
    signature: certificateSignature(der),
    hash: Buffer.from(crypto.createHash('sha256').update(b64).digest('hex')).toString('base64'),
  };
}

/* ───────── QR ───────── */

function tlv(tag: number, value: Buffer | string): Buffer {
  const v = typeof value === 'string' ? Buffer.from(value, 'utf8') : value;
  if (v.length > 255) throw new Error(`QR field ${tag} is too long`);
  return Buffer.concat([Buffer.from([tag, v.length]), v]);
}

export function phase2Qr(f: {
  seller: string; vatNumber: string; timestamp: string; total: string; vat: string;
  hash: string; signature: string; publicKey: Buffer; certificateSignature: Buffer | null;
}): string {
  return Buffer.concat([
    tlv(1, f.seller), tlv(2, f.vatNumber), tlv(3, f.timestamp), tlv(4, f.total), tlv(5, f.vat),
    tlv(6, f.hash), tlv(7, f.signature), tlv(8, f.publicKey),
    ...(f.certificateSignature ? [tlv(9, f.certificateSignature)] : []),
  ]).toString('base64');
}

/* ───────── Signature block ───────── */

const DS = 'http://www.w3.org/2000/09/xmldsig#';
const XADES = 'http://uri.etsi.org/01903/v1.3.2#';
const SHA256 = 'http://www.w3.org/2001/04/xmlenc#sha256';

/**
 * xades:SignedProperties. `forDigest` adds the ds namespace on each ds element — what an
 * inclusive C14N of this element renders, since `ds` is declared on an ancestor — matching the
 * Fatoora SDK's own signed-properties digest input.
 */
function signedProperties(signingTime: string, certHash: string, issuer: string, serial: string, forDigest: boolean): string {
  const ds: Record<string, string> = forDigest ? { 'xmlns:ds': DS } : {};
  return el('xades:SignedProperties', forDigest ? { 'xmlns:xades': XADES, Id: 'xadesSignedProperties' } : { Id: 'xadesSignedProperties' },
    el('xades:SignedSignatureProperties', null,
      t('xades:SigningTime', signingTime),
      el('xades:SigningCertificate', null,
        el('xades:Cert', null,
          el('xades:CertDigest', null,
            el('ds:DigestMethod', { ...ds, Algorithm: SHA256 }),
            t('ds:DigestValue', certHash, ds)),
          el('xades:IssuerSerial', null,
            t('ds:X509IssuerName', issuer, ds),
            t('ds:X509SerialNumber', serial, ds))))));
}

function ublExtensions(p: { invoiceHash: string; propsHash: string; signature: string; certificate: string; props: string }): string {
  const xpath = (expr: string) => el('ds:Transform', { Algorithm: 'http://www.w3.org/TR/1999/REC-xpath-19991116' }, t('ds:XPath', expr));
  return el('ext:UBLExtensions', null,
    el('ext:UBLExtension', null,
      t('ext:ExtensionURI', 'urn:oasis:names:specification:ubl:dsig:enveloped:xades'),
      el('ext:ExtensionContent', null,
        el('sig:UBLDocumentSignatures', {
          'xmlns:sac': 'urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2',
          'xmlns:sbc': 'urn:oasis:names:specification:ubl:schema:xsd:SignatureBasicComponents-2',
          'xmlns:sig': 'urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2',
        },
          el('sac:SignatureInformation', null,
            t('cbc:ID', 'urn:oasis:names:specification:ubl:signature:1'),
            t('sbc:ReferencedSignatureID', 'urn:oasis:names:specification:ubl:signature:Invoice'),
            el('ds:Signature', { 'xmlns:ds': DS, Id: 'signature' },
              el('ds:SignedInfo', null,
                el('ds:CanonicalizationMethod', { Algorithm: 'http://www.w3.org/2006/12/xml-c14n11' }),
                el('ds:SignatureMethod', { Algorithm: 'http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256' }),
                el('ds:Reference', { Id: 'invoiceSignedData', URI: '' },
                  el('ds:Transforms', null,
                    xpath('not(//ancestor-or-self::ext:UBLExtensions)'),
                    xpath('not(//ancestor-or-self::cac:Signature)'),
                    xpath("not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])"),
                    el('ds:Transform', { Algorithm: 'http://www.w3.org/2006/12/xml-c14n11' })),
                  el('ds:DigestMethod', { Algorithm: SHA256 }),
                  t('ds:DigestValue', p.invoiceHash)),
                el('ds:Reference', { Type: 'http://www.w3.org/2000/09/xmldsig#SignatureProperties', URI: '#xadesSignedProperties' },
                  el('ds:DigestMethod', { Algorithm: SHA256 }),
                  t('ds:DigestValue', p.propsHash))),
              t('ds:SignatureValue', p.signature),
              el('ds:KeyInfo', null, el('ds:X509Data', null, t('ds:X509Certificate', p.certificate))),
              el('ds:Object', null, el('xades:QualifyingProperties', { 'xmlns:xades': XADES, Target: 'signature' }, p.props))))))));
}

/** Hash of the canonical document without the signature block, cac:Signature and the QR. */
export function invoiceHash(unsignedCanonical: string): string {
  return crypto.createHash('sha256').update(unsignedCanonical, 'utf8').digest('base64');
}

export function signDocument(doc: ZatcaDocument, cert: SigningCertificate, now = new Date()): SignedDocument {
  const parts = buildUbl(doc);
  const pure = parts.head + parts.afterExtensions + parts.rest;
  const hash = invoiceHash(pure);

  const key = crypto.createPrivateKey(cert.privateKeyPem);
  const signature = crypto.createSign('sha256').update(Buffer.from(hash, 'base64')).sign(key).toString('base64');

  const info = certificateInfo(cert.binarySecurityToken);
  const { date, time } = riyadhDateTime(now);
  const signingTime = `${date}T${time}`;
  const propsHash = Buffer.from(
    crypto.createHash('sha256').update(signedProperties(signingTime, info.hash, info.issuer, info.serial, true), 'utf8').digest('hex'),
  ).toString('base64');

  const totals = documentTotals(doc.lines);
  const issued = riyadhDateTime(doc.issuedAt);
  const qr = phase2Qr({
    seller: doc.seller.name,
    vatNumber: doc.seller.vatNumber ?? '',
    timestamp: `${issued.date}T${issued.time}`,
    total: totals.taxInclusive.toFixed(2),
    vat: totals.tax.toFixed(2),
    hash,
    signature,
    publicKey: info.publicKeyDer,
    certificateSignature: doc.simplified ? info.signature : null,
  });

  const extensions = ublExtensions({
    invoiceHash: hash,
    propsHash,
    signature,
    certificate: info.base64,
    props: signedProperties(signingTime, info.hash, info.issuer, info.serial, false),
  });
  const xml = parts.head + extensions + parts.afterExtensions + qrReference(qr) + parts.signatureRef + parts.rest;
  return { xml, hash, qr, uuid: doc.uuid };
}

/** Reads the QR (base64) out of a ZATCA-returned XML, e.g. the cleared invoice ZATCA stamps. */
export function qrFromXml(xml: string): string | null {
  const m = /<cac:AdditionalDocumentReference>\s*<cbc:ID>QR<\/cbc:ID>[\s\S]*?<cbc:EmbeddedDocumentBinaryObject[^>]*>([^<]+)<\/cbc:EmbeddedDocumentBinaryObject>/.exec(xml);
  return m ? m[1].trim() : null;
}

export { escText };
