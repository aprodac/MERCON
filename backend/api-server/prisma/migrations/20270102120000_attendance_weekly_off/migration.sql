-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "own_days_off" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "weekly_off" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

-- AlterTable
ALTER TABLE "PayrollSettings" ADD COLUMN     "weekly_off" INTEGER[] DEFAULT ARRAY[5]::INTEGER[];
