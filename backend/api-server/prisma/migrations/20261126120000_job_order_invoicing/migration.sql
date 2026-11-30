-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "jobOrderId" UUID;

-- AlterTable
ALTER TABLE "InvoiceLine" ADD COLUMN     "jobOrderWorkId" UUID;

-- CreateIndex
CREATE INDEX "Invoice_jobOrderId_idx" ON "Invoice"("jobOrderId");

-- CreateIndex
CREATE INDEX "InvoiceLine_jobOrderWorkId_idx" ON "InvoiceLine"("jobOrderWorkId");

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_jobOrderId_fkey" FOREIGN KEY ("jobOrderId") REFERENCES "JobOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_jobOrderWorkId_fkey" FOREIGN KEY ("jobOrderWorkId") REFERENCES "JobOrderWork"("id") ON DELETE SET NULL ON UPDATE CASCADE;

