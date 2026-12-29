-- Invoice numbers continue from the customer's old software: new invoices take the first free
-- number from this one up. Empty (every deployment today) = start at 1, as before.
ALTER TABLE "Settings" ADD COLUMN "invoiceNumberStart" INTEGER;
