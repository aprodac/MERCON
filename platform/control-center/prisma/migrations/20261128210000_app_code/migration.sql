-- Company code typed into the Linaul apps; looked up by the public directory.
ALTER TABLE "Client" ADD COLUMN "app_code" TEXT;
CREATE UNIQUE INDEX "Client_app_code_key" ON "Client"("app_code");
