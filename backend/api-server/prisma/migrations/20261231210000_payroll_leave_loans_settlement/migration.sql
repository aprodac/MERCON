-- AlterTable
ALTER TABLE "AdvanceApplication" ADD COLUMN     "employeeSettlementId" UUID;

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "annual_leave_days" DECIMAL(5,2),
ADD COLUMN     "leave_opening_date" DATE,
ADD COLUMN     "leave_opening_days" DECIMAL(6,2);

-- AlterTable
ALTER TABLE "PayrollSettings" ADD COLUMN     "leaveProvisionAccountId" UUID,
ADD COLUMN     "serviceExpenseAccountId" UUID,
ADD COLUMN     "serviceProvisionAccountId" UUID;

-- AlterTable
ALTER TABLE "PayrollItem" ADD COLUMN     "leave_days" DECIMAL(5,2) NOT NULL DEFAULT 0.0,
ADD COLUMN     "planned_recovery" DECIMAL(12,2) NOT NULL DEFAULT 0.0;

-- CreateTable
CREATE TABLE "EmployeeLeave" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "pay_percent" INTEGER NOT NULL DEFAULT 100,
    "note" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeLeave_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeLoan" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "advanceId" UUID NOT NULL,
    "installment" DECIMAL(12,2) NOT NULL,
    "start_month" TEXT NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeLoan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeSettlement" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "last_day" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "years" DECIMAL(6,2) NOT NULL,
    "monthly_wage" DECIMAL(12,2) NOT NULL,
    "service_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "leave_days" DECIMAL(6,2) NOT NULL DEFAULT 0.0,
    "leave_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "other_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "deduction_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "loan_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "total" DECIMAL(12,2) NOT NULL,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Approved',
    "journalEntryId" UUID,
    "payableAccountId" UUID NOT NULL,
    "paymentEntryId" UUID,
    "paymentAccountId" UUID,
    "paid_date" DATE,
    "reference" TEXT,
    "created_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmployeeLeave_employeeId_start_date_idx" ON "EmployeeLeave"("employeeId", "start_date");

-- CreateIndex
CREATE INDEX "EmployeeLeave_start_date_end_date_idx" ON "EmployeeLeave"("start_date", "end_date");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeLoan_advanceId_key" ON "EmployeeLoan"("advanceId");

-- CreateIndex
CREATE INDEX "EmployeeLoan_employeeId_idx" ON "EmployeeLoan"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeSettlement_employeeId_key" ON "EmployeeSettlement"("employeeId");

-- CreateIndex
CREATE INDEX "AdvanceApplication_employeeSettlementId_idx" ON "AdvanceApplication"("employeeSettlementId");

-- AddForeignKey
ALTER TABLE "AdvanceApplication" ADD CONSTRAINT "AdvanceApplication_employeeSettlementId_fkey" FOREIGN KEY ("employeeSettlementId") REFERENCES "EmployeeSettlement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeLeave" ADD CONSTRAINT "EmployeeLeave_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeLoan" ADD CONSTRAINT "EmployeeLoan_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeLoan" ADD CONSTRAINT "EmployeeLoan_advanceId_fkey" FOREIGN KEY ("advanceId") REFERENCES "Advance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeSettlement" ADD CONSTRAINT "EmployeeSettlement_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

