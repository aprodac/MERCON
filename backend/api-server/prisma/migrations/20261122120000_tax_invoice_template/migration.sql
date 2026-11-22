-- Tax invoice template (owner, 22 Nov): fields the company's printed tax invoice shows.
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
