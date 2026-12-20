-- Arrival times (ETA) on customer tracking pages can be turned off for all companies,
-- one company, or one link. Null on a company / link = follow the level above.
ALTER TABLE "Settings" ADD COLUMN "tracking_show_eta" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Customer" ADD COLUMN "tracking_show_eta" BOOLEAN;
ALTER TABLE "trip_update_shares" ADD COLUMN "show_eta" BOOLEAN;
ALTER TABLE "customer_tracking_links" ADD COLUMN "show_eta" BOOLEAN;
