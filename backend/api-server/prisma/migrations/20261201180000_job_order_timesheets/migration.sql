-- Multi-service phase 3: daily timesheets per work entry and the client's sign-off per day.
-- CreateTable
CREATE TABLE "JobOrderTimesheet" (
    "id" UUID NOT NULL,
    "workId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "workerId" UUID,
    "label" TEXT,
    "start_time" TEXT,
    "end_time" TEXT,
    "break_minutes" INTEGER NOT NULL DEFAULT 0,
    "hours" DECIMAL(5,2) NOT NULL,
    "notes" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobOrderTimesheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobOrderTimesheetSignoff" (
    "id" UUID NOT NULL,
    "workId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "signer_name" TEXT NOT NULL,
    "signer_role" TEXT,
    "signature" TEXT NOT NULL,
    "signed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signed_by" UUID,

    CONSTRAINT "JobOrderTimesheetSignoff_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JobOrderTimesheet_workId_day_idx" ON "JobOrderTimesheet"("workId", "day");

-- CreateIndex
CREATE INDEX "JobOrderTimesheet_workerId_idx" ON "JobOrderTimesheet"("workerId");

-- CreateIndex
CREATE UNIQUE INDEX "JobOrderTimesheetSignoff_workId_day_key" ON "JobOrderTimesheetSignoff"("workId", "day");

-- AddForeignKey
ALTER TABLE "JobOrderTimesheet" ADD CONSTRAINT "JobOrderTimesheet_workId_fkey" FOREIGN KEY ("workId") REFERENCES "JobOrderWork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobOrderTimesheet" ADD CONSTRAINT "JobOrderTimesheet_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobOrderTimesheetSignoff" ADD CONSTRAINT "JobOrderTimesheetSignoff_workId_fkey" FOREIGN KEY ("workId") REFERENCES "JobOrderWork"("id") ON DELETE CASCADE ON UPDATE CASCADE;


