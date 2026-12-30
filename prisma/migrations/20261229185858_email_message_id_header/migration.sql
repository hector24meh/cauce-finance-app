-- AlterTable
ALTER TABLE "EmailMessage" ADD COLUMN     "messageIdHeader" VARCHAR(300);

-- CreateIndex
CREATE INDEX "EmailMessage_userId_messageIdHeader_idx" ON "EmailMessage"("userId", "messageIdHeader");

-- Los correos subidos usaban el Message-ID como externalId: se copia para deduplicar entre fuentes.
UPDATE "EmailMessage" SET "messageIdHeader" = "externalId" WHERE "source" = 'UPLOAD' AND "externalId" LIKE '%@%' AND "externalId" NOT LIKE '%pegado-%';
