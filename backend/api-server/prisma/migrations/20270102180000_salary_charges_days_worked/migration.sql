-- AlterTable
ALTER TABLE "EmployeeLeave" ADD COLUMN     "driverLeaveId" UUID;

-- AlterTable
ALTER TABLE "PayrollItem" ADD COLUMN     "charge_deduction" DECIMAL(12,2) NOT NULL DEFAULT 0.0;

-- CreateTable
CREATE TABLE "EmployeeDayWorked" (
    "employeeId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "created_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeDayWorked_pkey" PRIMARY KEY ("employeeId","day")
);

-- CreateTable
CREATE TABLE "SalaryCharge" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "expenseId" UUID,
    "reason" TEXT NOT NULL,
    "charge_date" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "installment" DECIMAL(12,2) NOT NULL,
    "start_month" TEXT NOT NULL,
    "stopped_at" TIMESTAMPTZ,
    "created_by" UUID,
    "updated_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalaryCharge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalaryChargeTake" (
    "id" UUID NOT NULL,
    "chargeId" UUID NOT NULL,
    "payrollItemId" UUID,
    "settlementId" UUID,
    "amount" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalaryChargeTake_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SalaryCharge_expenseId_key" ON "SalaryCharge"("expenseId");

-- CreateIndex
CREATE INDEX "SalaryCharge_employeeId_idx" ON "SalaryCharge"("employeeId");

-- CreateIndex
CREATE INDEX "SalaryChargeTake_chargeId_idx" ON "SalaryChargeTake"("chargeId");

-- CreateIndex
CREATE INDEX "SalaryChargeTake_payrollItemId_idx" ON "SalaryChargeTake"("payrollItemId");

-- CreateIndex
CREATE INDEX "SalaryChargeTake_settlementId_idx" ON "SalaryChargeTake"("settlementId");

-- CreateIndex
CREATE INDEX "EmployeeLeave_driverLeaveId_idx" ON "EmployeeLeave"("driverLeaveId");

-- AddForeignKey
ALTER TABLE "EmployeeDayWorked" ADD CONSTRAINT "EmployeeDayWorked_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryCharge" ADD CONSTRAINT "SalaryCharge_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryChargeTake" ADD CONSTRAINT "SalaryChargeTake_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "SalaryCharge"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryChargeTake" ADD CONSTRAINT "SalaryChargeTake_payrollItemId_fkey" FOREIGN KEY ("payrollItemId") REFERENCES "PayrollItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryChargeTake" ADD CONSTRAINT "SalaryChargeTake_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "EmployeeSettlement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

