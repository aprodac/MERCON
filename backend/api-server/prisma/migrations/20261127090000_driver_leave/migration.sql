-- Driver leave (module `driver-leave`, opt-in). Additive only: two enums and one table.

-- CreateEnum
CREATE TYPE "DriverLeaveType" AS ENUM ('Annual', 'Sick', 'Emergency', 'Unpaid', 'Other');

-- CreateEnum
CREATE TYPE "DriverLeaveStatus" AS ENUM ('Requested', 'Approved', 'Rejected', 'Cancelled');

-- CreateTable
CREATE TABLE "DriverLeave" (
    "id" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "type" "DriverLeaveType" NOT NULL DEFAULT 'Annual',
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" "DriverLeaveStatus" NOT NULL DEFAULT 'Requested',
    "reason" TEXT,
    "from_driver" BOOLEAN NOT NULL DEFAULT false,
    "decision_note" TEXT,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ,
    "created_by" UUID,
    "updated_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DriverLeave_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DriverLeave_driverId_start_date_idx" ON "DriverLeave"("driverId", "start_date");

-- CreateIndex
CREATE INDEX "DriverLeave_status_start_date_idx" ON "DriverLeave"("status", "start_date");

-- AddForeignKey
ALTER TABLE "DriverLeave" ADD CONSTRAINT "DriverLeave_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
