-- HR & Payroll (module `payroll`): employees, salary presets, monthly payroll runs and their payments.
-- Additive: new tables, optional columns on DriverSalary and AdvanceApplication. Existing salaries keep their driver.
-- AlterTable
ALTER TABLE "DriverSalary" ADD COLUMN     "employeeId" UUID,
ADD COLUMN     "fixed_deduction" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
ADD COLUMN     "food_allowance" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
ADD COLUMN     "housing_allowance" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
ADD COLUMN     "transport_allowance" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
ALTER COLUMN "driverId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "AdvanceApplication" ADD COLUMN     "payrollItemId" UUID;

-- CreateTable
CREATE TABLE "Employee" (
    "id" UUID NOT NULL,
    "ref_id" TEXT,
    "driverId" UUID,
    "full_name" TEXT NOT NULL,
    "full_name_ar" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "job_title" TEXT,
    "department" TEXT,
    "nationality" TEXT,
    "joining_date" DATE,
    "leaving_date" DATE,
    "gosi_type" TEXT NOT NULL DEFAULT 'Expat',
    "id_number" TEXT,
    "id_expiry" DATE,
    "passport_number" TEXT,
    "passport_expiry" DATE,
    "pay_method" TEXT NOT NULL DEFAULT 'Bank',
    "bank_name" TEXT,
    "iban" TEXT,
    "notes" TEXT,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ,

    CONSTRAINT "Employee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeFile" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "file_url" TEXT NOT NULL,
    "created_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalaryTemplate" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "base_salary" DECIMAL(12,2) NOT NULL,
    "housing_allowance" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "transport_allowance" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "food_allowance" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "other_allowance" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "fixed_deduction" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "updated_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalaryTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollSettings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "salaryExpenseAccountId" UUID,
    "driverExpenseAccountId" UUID,
    "salaryPayableAccountId" UUID,
    "gosiExpenseAccountId" UUID,
    "gosiPayableAccountId" UUID,
    "deductionAccountId" UUID,
    "gosi_rates" JSONB,
    "gosi_wage_cap" DECIMAL(12,2) NOT NULL DEFAULT 45000,
    "day_basis" TEXT NOT NULL DEFAULT '30',
    "hours_per_day" DECIMAL(4,2) NOT NULL DEFAULT 8,
    "overtime_percent" DECIMAL(5,2) NOT NULL DEFAULT 50,
    "pay_day" INTEGER NOT NULL DEFAULT 0,
    "updated_by" UUID,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollRun" (
    "id" UUID NOT NULL,
    "ref_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Draft',
    "journalEntryId" UUID,
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ,
    "salaryPayableAccountId" UUID,
    "gosiPayableAccountId" UUID,
    "created_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollItem" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "included" BOOLEAN NOT NULL DEFAULT true,
    "overtime_hours" DECIMAL(7,2) NOT NULL DEFAULT 0.0,
    "bonus" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "absent_days" DECIMAL(5,2) NOT NULL DEFAULT 0.0,
    "other_deduction" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "advance_recovery" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "note" TEXT,
    "days_paid" DECIMAL(5,2) NOT NULL DEFAULT 0.0,
    "base_salary" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "housing_allowance" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "transport_allowance" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "food_allowance" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "other_allowance" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "overtime_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "absence_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "fixed_deduction" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "gosi_employee" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "gosi_employer" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "gross" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "net" DECIMAL(12,2) NOT NULL DEFAULT 0.0,
    "paymentId" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollPayment" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'Salary',
    "amount" DECIMAL(12,2) NOT NULL,
    "paid_date" TIMESTAMPTZ NOT NULL,
    "paymentAccountId" UUID NOT NULL,
    "reference" TEXT,
    "journalEntryId" UUID,
    "undone_at" TIMESTAMPTZ,
    "created_by" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayrollPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Employee_ref_id_key" ON "Employee"("ref_id");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_driverId_key" ON "Employee"("driverId");

-- CreateIndex
CREATE INDEX "Employee_deletedAt_full_name_idx" ON "Employee"("deletedAt", "full_name");

-- CreateIndex
CREATE INDEX "EmployeeFile_employeeId_idx" ON "EmployeeFile"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "SalaryTemplate_name_key" ON "SalaryTemplate"("name");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRun_ref_id_key" ON "PayrollRun"("ref_id");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRun_month_key" ON "PayrollRun"("month");

-- CreateIndex
CREATE INDEX "PayrollItem_employeeId_idx" ON "PayrollItem"("employeeId");

-- CreateIndex
CREATE INDEX "PayrollItem_paymentId_idx" ON "PayrollItem"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollItem_runId_employeeId_key" ON "PayrollItem"("runId", "employeeId");

-- CreateIndex
CREATE INDEX "PayrollPayment_runId_idx" ON "PayrollPayment"("runId");

-- CreateIndex
CREATE INDEX "DriverSalary_employeeId_deletedAt_idx" ON "DriverSalary"("employeeId", "deletedAt");

-- CreateIndex
CREATE INDEX "AdvanceApplication_payrollItemId_idx" ON "AdvanceApplication"("payrollItemId");

-- AddForeignKey
ALTER TABLE "DriverSalary" ADD CONSTRAINT "DriverSalary_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdvanceApplication" ADD CONSTRAINT "AdvanceApplication_payrollItemId_fkey" FOREIGN KEY ("payrollItemId") REFERENCES "PayrollItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeFile" ADD CONSTRAINT "EmployeeFile_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollItem" ADD CONSTRAINT "PayrollItem_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PayrollRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollItem" ADD CONSTRAINT "PayrollItem_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollItem" ADD CONSTRAINT "PayrollItem_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "PayrollPayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollPayment" ADD CONSTRAINT "PayrollPayment_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PayrollRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A salary belongs to exactly one person: a driver, or an employee who is not a driver.
ALTER TABLE "DriverSalary" ADD CONSTRAINT "DriverSalary_one_owner" CHECK (("driverId" IS NULL) <> ("employeeId" IS NULL));
