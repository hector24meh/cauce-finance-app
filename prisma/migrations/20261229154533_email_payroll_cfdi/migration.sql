-- AlterTable
ALTER TABLE "EmailMessage" ADD COLUMN     "fiscalUuid" VARCHAR(36);

-- CreateIndex
CREATE UNIQUE INDEX "EmailMessage_userId_fiscalUuid_key" ON "EmailMessage"("userId", "fiscalUuid");

