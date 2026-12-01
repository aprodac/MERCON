-- Kind of company (business pack) saved on the company's settings, so the apps can lay themselves out
-- for it. Additive: existing companies stay empty (null = Contract layout, as before) until Linaul sets it.
ALTER TABLE "Settings" ADD COLUMN "businessPack" TEXT;
