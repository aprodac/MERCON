-- Tax invoice template + ZATCA e-invoicing (owner, 22 Nov).
-- Additive only: new nullable columns, no data changed.

-- Customer: their VAT registration, billing address and attention line.
ALTER TABLE "Customer" ADD COLUMN "vat_number" TEXT;
ALTER TABLE "Customer" ADD COLUMN "billing_address" TEXT;
ALTER TABLE "Customer" ADD COLUMN "attention" TEXT;

-- Invoice: the customer's purchase order number.
ALTER TABLE "Invoice" ADD COLUMN "po_number" TEXT;

-- Settings: letterhead artwork, stamp and contact details for the printed invoice.
ALTER TABLE "Settings" ADD COLUMN "invoiceHeaderUrl" TEXT;
ALTER TABLE "Settings" ADD COLUMN "invoiceFooterUrl" TEXT;
ALTER TABLE "Settings" ADD COLUMN "invoiceStampUrl" TEXT;
ALTER TABLE "Settings" ADD COLUMN "companyNameAr" TEXT;
ALTER TABLE "Settings" ADD COLUMN "companyAddress" TEXT;
ALTER TABLE "Settings" ADD COLUMN "companyPhone" TEXT;
ALTER TABLE "Settings" ADD COLUMN "companyEmail" TEXT;
ALTER TABLE "Settings" ADD COLUMN "companyWebsite" TEXT;

-- Customer: CR number and national address, for the buyer on ZATCA e-invoices.
ALTER TABLE "Customer" ADD COLUMN "cr_number" TEXT;
ALTER TABLE "Customer" ADD COLUMN "building_number" TEXT;
ALTER TABLE "Customer" ADD COLUMN "street_name" TEXT;
ALTER TABLE "Customer" ADD COLUMN "district" TEXT;
ALTER TABLE "Customer" ADD COLUMN "city" TEXT;
ALTER TABLE "Customer" ADD COLUMN "postal_code" TEXT;

-- ZATCA e-invoicing: what each invoice / credit note sent and what ZATCA answered.
ALTER TABLE "Invoice" ADD COLUMN "zatca_uuid" UUID;
ALTER TABLE "Invoice" ADD COLUMN "zatca_icv" INTEGER;
ALTER TABLE "Invoice" ADD COLUMN "zatca_hash" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "zatca_status" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "zatca_qr" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "zatca_xml" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "zatca_messages" JSONB;
ALTER TABLE "Invoice" ADD COLUMN "zatca_submitted_at" TIMESTAMPTZ;

ALTER TABLE "CreditNote" ADD COLUMN "zatca_uuid" UUID;
ALTER TABLE "CreditNote" ADD COLUMN "zatca_icv" INTEGER;
ALTER TABLE "CreditNote" ADD COLUMN "zatca_hash" TEXT;
ALTER TABLE "CreditNote" ADD COLUMN "zatca_status" TEXT;
ALTER TABLE "CreditNote" ADD COLUMN "zatca_qr" TEXT;
ALTER TABLE "CreditNote" ADD COLUMN "zatca_xml" TEXT;
ALTER TABLE "CreditNote" ADD COLUMN "zatca_messages" JSONB;
ALTER TABLE "CreditNote" ADD COLUMN "zatca_submitted_at" TIMESTAMPTZ;
