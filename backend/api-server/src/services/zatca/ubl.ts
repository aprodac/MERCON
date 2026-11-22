/**
 * ZATCA e-invoice documents (UBL 2.1, KSA profile): standard and simplified tax invoices, credit
 * notes (381) and debit notes (383), following the E-invoicing Data Dictionary and the Fatoora SDK
 * samples.
 *
 * The XML is written in canonical form from the start (C14N 1.1 rules: no XML declaration, no
 * whitespace between elements, every element closed with an end tag, namespace declarations then
 * attributes in order, the C14N escaping). That way the invoice hash ZATCA recomputes (C14N of the
 * document without UBLExtensions, cac:Signature and the QR reference) is the SHA-256 of exactly
 * the string we produce with those three parts left out — no XML library needed.
 */

export type ZatcaDocKind = 'invoice' | 'credit' | 'debit';

export interface ZatcaParty {
  name: string;
  vatNumber: string | null;
  /** CRN, or another identifier when there is no VAT number (schemeID). */
  otherId?: { scheme: 'CRN' | 'MOM' | 'MLS' | '700' | 'SAG' | 'NAT' | 'GCC' | 'IQA' | 'PAS' | 'OTH'; value: string } | null;
  address: { street: string; building: string; district: string; city: string; postalCode: string; additionalNumber?: string | null; country: string };
}

export interface ZatcaLine {
  name: string;
  quantity: number;
  /** Unit price before any line discount. */
  price: number;
  /** Line net amount (quantity × price − discount), as stored on the invoice line. */
  net: number;
  /** VAT percentage (15 or 0). */
  taxPercent: number;
  /** Line VAT, as stored. */
  tax: number;
}

export interface ZatcaDocument {
  kind: ZatcaDocKind;
  /** true = simplified (B2C, reported); false = standard (B2B, cleared). */
  simplified: boolean;
  number: string;
  uuid: string;
  issuedAt: Date;
  /** Date the service was supplied (KSA-5); defaults to the issue date. */
  supplyDate?: Date | null;
  currency: 'SAR';
  icv: number;
  previousHash: string;
  /** Credit / debit notes: the original invoice number and the reason (KSA-10). */
  billingReference?: string | null;
  reason?: string | null;
  purchaseOrder?: string | null;
  note?: string | null;
  seller: ZatcaParty;
  buyer: ZatcaParty | null;
  lines: ZatcaLine[];
  /** 10 cash, 30 credit transfer, 42 bank account, 48 card, 1 not defined. */
  paymentMeansCode?: string;
}

/** The first previous-invoice hash: base64 of the hex SHA-256 of "0" (ZATCA guidelines). */
export const FIRST_PIH = 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==';

/** The VAT exemption used for zero-rated lines: international transport of goods. */
export const ZERO_RATE_REASON = { code: 'VATEX-SA-34-1', text: 'The international transport of Goods' };

const NS = {
  inv: 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
  cac: 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
  cbc: 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
  ext: 'urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2',
};

/* ───────── Canonical XML writing ───────── */

/** C14N text escaping. */
export const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
/** C14N attribute escaping. */
export const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;').replace(/\r/g, '&#xD;');

type Attrs = Record<string, string>;
/** An element: attributes in the order given (callers pass them sorted), children concatenated. */
export function el(name: string, attrs: Attrs | null, ...children: (string | null | undefined | false)[]): string {
  const a = attrs ? Object.entries(attrs).map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('') : '';
  return `<${name}${a}>${children.filter((c): c is string => typeof c === 'string').join('')}</${name}>`;
}
/** A text element. */
export const t = (name: string, text: string | number, attrs?: Attrs) => el(name, attrs ?? null, escText(String(text)));

const amt = (n: number) => (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2);
const qty = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1e6) / 1e6));
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Date and time in Riyadh (KSA local time), as ZATCA's IssueDate / IssueTime. */
export function riyadhDateTime(d: Date): { date: string; time: string } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(d).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}` };
}

/* ───────── Document ───────── */

function party(tag: 'cac:AccountingSupplierParty' | 'cac:AccountingCustomerParty', p: ZatcaParty): string {
  const a = p.address;
  return el(tag, null, el('cac:Party', null,
    p.otherId ? el('cac:PartyIdentification', null, t('cbc:ID', p.otherId.value, { schemeID: p.otherId.scheme })) : null,
    el('cac:PostalAddress', null,
      a.street ? t('cbc:StreetName', a.street) : null,
      a.additionalNumber ? t('cbc:AdditionalStreetName', a.additionalNumber) : null,
      a.building ? t('cbc:BuildingNumber', a.building) : null,
      a.district ? t('cbc:CitySubdivisionName', a.district) : null,
      a.city ? t('cbc:CityName', a.city) : null,
      a.postalCode ? t('cbc:PostalZone', a.postalCode) : null,
      el('cac:Country', null, t('cbc:IdentificationCode', a.country || 'SA')),
    ),
    el('cac:PartyTaxScheme', null,
      p.vatNumber ? t('cbc:CompanyID', p.vatNumber) : null,
      el('cac:TaxScheme', null, t('cbc:ID', 'VAT')),
    ),
    el('cac:PartyLegalEntity', null, t('cbc:RegistrationName', p.name)),
  ));
}

const category = (percent: number) => (percent > 0 ? 'S' : 'Z');

function taxCategory(tag: 'cac:TaxCategory' | 'cac:ClassifiedTaxCategory', percent: number, withReason: boolean): string {
  const id = category(percent);
  return el(tag, null,
    tag === 'cac:TaxCategory' ? t('cbc:ID', id, { schemeAgencyID: '6', schemeID: 'UN/ECE 5305' }) : t('cbc:ID', id),
    t('cbc:Percent', percent.toFixed(2)),
    withReason && id === 'Z' ? t('cbc:TaxExemptionReasonCode', ZERO_RATE_REASON.code) : null,
    withReason && id === 'Z' ? t('cbc:TaxExemptionReason', ZERO_RATE_REASON.text) : null,
    el('cac:TaxScheme', null, tag === 'cac:TaxCategory' ? t('cbc:ID', 'VAT', { schemeAgencyID: '6', schemeID: 'UN/ECE 5153' }) : t('cbc:ID', 'VAT')),
  );
}

export interface DocumentTotals { lineTotal: number; taxExclusive: number; tax: number; taxInclusive: number; subtotals: { percent: number; taxable: number; tax: number }[] }

/** Totals as ZATCA checks them: VAT per category = taxable × rate, rounded once. */
export function documentTotals(lines: ZatcaLine[]): DocumentTotals {
  const byRate = new Map<number, number>();
  for (const l of lines) byRate.set(l.taxPercent, r2((byRate.get(l.taxPercent) ?? 0) + l.net));
  const subtotals = [...byRate.entries()].sort((a, b) => b[0] - a[0]).map(([percent, taxable]) => ({ percent, taxable, tax: r2((taxable * percent) / 100) }));
  const lineTotal = r2(lines.reduce((s, l) => s + l.net, 0));
  const tax = r2(subtotals.reduce((s, x) => s + x.tax, 0));
  return { lineTotal, taxExclusive: lineTotal, tax, taxInclusive: r2(lineTotal + tax), subtotals };
}

/**
 * The document with placeholders for the signature block and QR, both in canonical form:
 * `{ full }` is filled in by the signer; `forHash` is what the invoice hash is taken over.
 */
export function buildUbl(doc: ZatcaDocument): { head: string; afterExtensions: string; qrSlot: string; signatureRef: string; rest: string } {
  if (!doc.lines.length) throw new Error('A ZATCA document needs at least one line');
  const cur = doc.currency;
  const { date, time } = riyadhDateTime(doc.issuedAt);
  const typeCode = doc.kind === 'credit' ? '381' : doc.kind === 'debit' ? '383' : '388';
  // KSA-2: 01 standard / 02 simplified, then third-party, nominal, exports, summary, self-billed flags
  const typeName = doc.simplified ? '0200000' : '0100000';
  const totals = documentTotals(doc.lines);
  const money = (_n: number) => ({ currencyID: cur });

  const head = `<Invoice xmlns="${NS.inv}" xmlns:cac="${NS.cac}" xmlns:cbc="${NS.cbc}" xmlns:ext="${NS.ext}">`;

  const afterExtensions = [
    t('cbc:ProfileID', 'reporting:1.0'),
    t('cbc:ID', doc.number),
    t('cbc:UUID', doc.uuid),
    t('cbc:IssueDate', date),
    t('cbc:IssueTime', time),
    t('cbc:InvoiceTypeCode', typeCode, { name: typeName }),
    doc.note ? t('cbc:Note', doc.note.slice(0, 1000), { languageID: 'en' }) : '',
    t('cbc:DocumentCurrencyCode', cur),
    t('cbc:TaxCurrencyCode', 'SAR'),
    doc.purchaseOrder ? el('cac:OrderReference', null, t('cbc:ID', doc.purchaseOrder)) : '',
    doc.kind !== 'invoice' ? el('cac:BillingReference', null, el('cac:InvoiceDocumentReference', null, t('cbc:ID', doc.billingReference || 'N/A'))) : '',
    el('cac:AdditionalDocumentReference', null, t('cbc:ID', 'ICV'), t('cbc:UUID', doc.icv)),
    el('cac:AdditionalDocumentReference', null, t('cbc:ID', 'PIH'),
      el('cac:Attachment', null, t('cbc:EmbeddedDocumentBinaryObject', doc.previousHash, { mimeCode: 'text/plain' }))),
  ].join('');

  const signatureRef = el('cac:Signature', null,
    t('cbc:ID', 'urn:oasis:names:specification:ubl:signature:Invoice'),
    t('cbc:SignatureMethod', 'urn:oasis:names:specification:ubl:dsig:enveloped:xades'));

  const supply = riyadhDateTime(doc.supplyDate ?? doc.issuedAt).date;
  const rest = [
    party('cac:AccountingSupplierParty', doc.seller),
    doc.buyer ? party('cac:AccountingCustomerParty', doc.buyer) : el('cac:AccountingCustomerParty', null, el('cac:Party', null)),
    doc.simplified ? '' : el('cac:Delivery', null, t('cbc:ActualDeliveryDate', supply)),
    el('cac:PaymentMeans', null,
      t('cbc:PaymentMeansCode', doc.paymentMeansCode ?? '30'),
      doc.kind !== 'invoice' ? t('cbc:InstructionNote', (doc.reason || 'Correction').slice(0, 1000)) : null),
    el('cac:TaxTotal', null, t('cbc:TaxAmount', amt(totals.tax), money(totals.tax))),
    el('cac:TaxTotal', null,
      t('cbc:TaxAmount', amt(totals.tax), money(totals.tax)),
      ...totals.subtotals.map((s) => el('cac:TaxSubtotal', null,
        t('cbc:TaxableAmount', amt(s.taxable), money(s.taxable)),
        t('cbc:TaxAmount', amt(s.tax), money(s.tax)),
        taxCategory('cac:TaxCategory', s.percent, true)))),
    el('cac:LegalMonetaryTotal', null,
      t('cbc:LineExtensionAmount', amt(totals.lineTotal), money(0)),
      t('cbc:TaxExclusiveAmount', amt(totals.taxExclusive), money(0)),
      t('cbc:TaxInclusiveAmount', amt(totals.taxInclusive), money(0)),
      t('cbc:AllowanceTotalAmount', '0.00', money(0)),
      t('cbc:PrepaidAmount', '0.00', money(0)),
      t('cbc:PayableAmount', amt(totals.taxInclusive), money(0))),
    ...doc.lines.map((l, i) => {
      const gross = r2(l.quantity * l.price);
      const discount = r2(gross - l.net);
      return el('cac:InvoiceLine', null,
        t('cbc:ID', i + 1),
        t('cbc:InvoicedQuantity', qty(l.quantity), { unitCode: 'PCE' }),
        t('cbc:LineExtensionAmount', amt(l.net), money(0)),
        el('cac:TaxTotal', null,
          t('cbc:TaxAmount', amt(l.tax), money(0)),
          t('cbc:RoundingAmount', amt(l.net + l.tax), money(0))),
        el('cac:Item', null, t('cbc:Name', l.name.slice(0, 1000)), taxCategory('cac:ClassifiedTaxCategory', l.taxPercent, false)),
        el('cac:Price', null,
          t('cbc:PriceAmount', discount > 0.004 ? amt(l.net / l.quantity) : amt(l.price), money(0)),
          discount > 0.004
            ? el('cac:AllowanceCharge', null, t('cbc:ChargeIndicator', 'false'), t('cbc:AllowanceChargeReason', 'discount'), t('cbc:Amount', amt(discount / l.quantity), money(0)), t('cbc:BaseAmount', amt(l.price), money(0)))
            : null));
    }),
    '</Invoice>',
  ].join('');

  // QR reference sits after PIH; filled in by the signer.
  return { head, afterExtensions, qrSlot: '', signatureRef, rest };
}

/** The QR AdditionalDocumentReference, placed after PIH. */
export const qrReference = (qrBase64: string) =>
  el('cac:AdditionalDocumentReference', null, t('cbc:ID', 'QR'), el('cac:Attachment', null, t('cbc:EmbeddedDocumentBinaryObject', qrBase64, { mimeCode: 'text/plain' })));
