-- Multi-service phase 2: named crew on each job order work entry.
-- CreateTable
CREATE TABLE "JobOrderWorkMember" (
    "id" UUID NOT NULL,
    "workId" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "role" TEXT,
    "is_lead" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobOrderWorkMember_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JobOrderWorkMember_workerId_idx" ON "JobOrderWorkMember"("workerId");

-- CreateIndex
CREATE UNIQUE INDEX "JobOrderWorkMember_workId_workerId_key" ON "JobOrderWorkMember"("workId", "workerId");

-- AddForeignKey
ALTER TABLE "JobOrderWorkMember" ADD CONSTRAINT "JobOrderWorkMember_workId_fkey" FOREIGN KEY ("workId") REFERENCES "JobOrderWork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobOrderWorkMember" ADD CONSTRAINT "JobOrderWorkMember_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

