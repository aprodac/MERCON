-- AlterTable
ALTER TABLE "Driver" ADD COLUMN     "bata_per_day" DECIMAL(12,2);

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "advanceId" UUID,
ADD COLUMN     "paid_by_driver" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Advance" ADD COLUMN     "tripId" UUID;

-- AlterTable
ALTER TABLE "Settings" ADD COLUMN     "defaultBataPerDay" DECIMAL(12,2);

-- CreateIndex
CREATE INDEX "Expense_advanceId_idx" ON "Expense"("advanceId");

-- CreateIndex
CREATE INDEX "Advance_tripId_idx" ON "Advance"("tripId");

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_advanceId_fkey" FOREIGN KEY ("advanceId") REFERENCES "Advance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Advance" ADD CONSTRAINT "Advance_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

