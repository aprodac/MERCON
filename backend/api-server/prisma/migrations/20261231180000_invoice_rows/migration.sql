-- How an invoice prints its trips: one row per quotation at the price per trip (TRIPS), one row per
-- truck at the monthly price (MONTHLY), or one row per trip (EACH). Additive: old invoices stay null.
ALTER TABLE "Customer" ADD COLUMN "invoice_style" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "line_style" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "line_options" JSONB;
ALTER TABLE "InvoiceLine" ADD COLUMN "row_no" INTEGER;
ALTER TABLE "InvoiceLine" ADD COLUMN "row_label" TEXT;
ALTER TABLE "InvoiceLine" ADD COLUMN "row_qty" DOUBLE PRECISION;
