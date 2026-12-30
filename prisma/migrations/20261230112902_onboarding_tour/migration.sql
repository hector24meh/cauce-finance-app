-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'UPCOMING_INCOME';

-- AlterTable
ALTER TABLE "EmailConnection" ADD COLUMN     "syncEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "RecurringTransaction" ADD COLUMN     "incomeKind" VARCHAR(20),
ADD COLUMN     "isVariable" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "monthDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "notes" VARCHAR(500),
ADD COLUMN     "reminderDaysBefore" INTEGER;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "onboardingCompletedAt" TIMESTAMPTZ(3),
ADD COLUMN     "onboardingData" JSONB,
ADD COLUMN     "onboardingStep" VARCHAR(20),
ADD COLUMN     "tourCompletedAt" TIMESTAMPTZ(3),
ADD COLUMN     "tourDismissedAt" TIMESTAMPTZ(3);


-- Las cuentas que ya existían no pasan por el asistente (ya están configuradas).
UPDATE "User" SET "onboardingCompletedAt" = CURRENT_TIMESTAMP, "onboardingStep" = 'done' WHERE "onboardingCompletedAt" IS NULL;
