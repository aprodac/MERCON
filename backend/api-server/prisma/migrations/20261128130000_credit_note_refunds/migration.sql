-- AlterTable
ALTER TABLE "CreditNote" ADD COLUMN     "applied_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
ADD COLUMN     "refunded_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
ADD COLUMN     "remaining_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.0;

-- CreateTable
CREATE TABLE "CreditNoteApplication" (
    "id" UUID NOT NULL,
    "creditNoteId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "applied_date" TIMESTAMPTZ NOT NULL,
    "created_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreditNoteApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerRefund" (
    "id" UUID NOT NULL,
    "ref_id" TEXT,
    "customerId" UUID NOT NULL,
    "creditNoteId" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "refund_date" TIMESTAMPTZ NOT NULL,
    "accountId" UUID NOT NULL,
    "payment_method" TEXT,
    "reference" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Issued',
    "journalEntryId" UUID,
    "voidedAt" TIMESTAMPTZ,
    "created_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerRefund_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CreditNoteApplication_creditNoteId_idx" ON "CreditNoteApplication"("creditNoteId");

-- CreateIndex
CREATE INDEX "CreditNoteApplication_invoiceId_idx" ON "CreditNoteApplication"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerRefund_ref_id_key" ON "CustomerRefund"("ref_id");

-- CreateIndex
CREATE INDEX "CustomerRefund_customerId_idx" ON "CustomerRefund"("customerId");

-- CreateIndex
CREATE INDEX "CustomerRefund_creditNoteId_idx" ON "CustomerRefund"("creditNoteId");

-- CreateIndex
CREATE INDEX "CustomerRefund_status_idx" ON "CustomerRefund"("status");

-- AddForeignKey
ALTER TABLE "CreditNoteApplication" ADD CONSTRAINT "CreditNoteApplication_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNoteApplication" ADD CONSTRAINT "CreditNoteApplication_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerRefund" ADD CONSTRAINT "CustomerRefund_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerRefund" ADD CONSTRAINT "CustomerRefund_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Backfill: until now an issued credit note always came off its own invoice in full, so record that
-- as one application per note. applied = total, nothing refunded, no credit left — nothing changes.
INSERT INTO "CreditNoteApplication" ("id", "creditNoteId", "invoiceId", "amount", "applied_date", "created_by", "createdAt")
SELECT gen_random_uuid(), cn."id", cn."invoiceId", cn."total_amount", cn."credit_date", cn."created_by", cn."createdAt"
FROM "CreditNote" cn
WHERE cn."status" = 'Issued';

UPDATE "CreditNote" SET "applied_amount" = "total_amount" WHERE "status" = 'Issued';
