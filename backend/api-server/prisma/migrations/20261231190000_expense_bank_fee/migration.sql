-- The bank's fee for paying an expense, apart from the expense's own amount, and how it was sent.
ALTER TABLE "Expense" ADD COLUMN "bank_fee" DECIMAL(12,2) NOT NULL DEFAULT 0.0;
ALTER TABLE "Expense" ADD COLUMN "transfer_way" TEXT;
-- Where those fees post, and each bank account's prices.
ALTER TABLE "Settings" ADD COLUMN "defaultBankChargesAccountId" UUID;
ALTER TABLE "Settings" ADD COLUMN "bankTransferPrices" JSONB;
