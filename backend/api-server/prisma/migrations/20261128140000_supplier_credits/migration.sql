-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "attachment_url" TEXT,
ADD COLUMN     "credited_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
ADD COLUMN     "supplier_ref" TEXT;

-- CreateTable
CREATE TABLE "SupplierCredit" (
    "id" UUID NOT NULL,
    "ref_id" TEXT,
    "billId" UUID NOT NULL,
    "providerId" UUID,
    "payee_name" TEXT,
    "credit_date" TIMESTAMPTZ NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Issued',
    "subtotal" DECIMAL(12,2) NOT NULL,
    "tax_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "total_amount" DECIMAL(12,2) NOT NULL,
    "applied_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "refunded_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "remaining_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "journalEntryId" UUID,
    "voidedAt" TIMESTAMPTZ,
    "created_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierCredit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierCreditLine" (
    "id" UUID NOT NULL,
    "creditId" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "accountId" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "tax_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,

    CONSTRAINT "SupplierCreditLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierCreditApplication" (
    "id" UUID NOT NULL,
    "creditId" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "applied_date" TIMESTAMPTZ NOT NULL,
    "created_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierCreditApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierRefund" (
    "id" UUID NOT NULL,
    "ref_id" TEXT,
    "creditId" UUID NOT NULL,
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

    CONSTRAINT "SupplierRefund_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SupplierCredit_ref_id_key" ON "SupplierCredit"("ref_id");

-- CreateIndex
CREATE INDEX "SupplierCredit_billId_idx" ON "SupplierCredit"("billId");

-- CreateIndex
CREATE INDEX "SupplierCredit_providerId_idx" ON "SupplierCredit"("providerId");

-- CreateIndex
CREATE INDEX "SupplierCredit_status_idx" ON "SupplierCredit"("status");

-- CreateIndex
CREATE INDEX "SupplierCreditLine_creditId_idx" ON "SupplierCreditLine"("creditId");

-- CreateIndex
CREATE INDEX "SupplierCreditApplication_creditId_idx" ON "SupplierCreditApplication"("creditId");

-- CreateIndex
CREATE INDEX "SupplierCreditApplication_billId_idx" ON "SupplierCreditApplication"("billId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierRefund_ref_id_key" ON "SupplierRefund"("ref_id");

-- CreateIndex
CREATE INDEX "SupplierRefund_creditId_idx" ON "SupplierRefund"("creditId");

-- CreateIndex
CREATE INDEX "SupplierRefund_status_idx" ON "SupplierRefund"("status");

-- AddForeignKey
ALTER TABLE "SupplierCredit" ADD CONSTRAINT "SupplierCredit_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCreditLine" ADD CONSTRAINT "SupplierCreditLine_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "SupplierCredit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCreditLine" ADD CONSTRAINT "SupplierCreditLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCreditApplication" ADD CONSTRAINT "SupplierCreditApplication_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "SupplierCredit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCreditApplication" ADD CONSTRAINT "SupplierCreditApplication_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierRefund" ADD CONSTRAINT "SupplierRefund_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "SupplierCredit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierRefund" ADD CONSTRAINT "SupplierRefund_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

