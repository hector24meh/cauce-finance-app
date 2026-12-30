-- AlterTable
ALTER TABLE "CreditCardStatement" ADD COLUMN     "importBatchId" TEXT;

-- AlterTable
ALTER TABLE "ImportBatch" ADD COLUMN     "bank" VARCHAR(40),
ADD COLUMN     "closingBalance" DECIMAL(14,2),
ADD COLUMN     "confirmedTransactionIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "fileHash" CHAR(64),
ADD COLUMN     "kind" VARCHAR(20) NOT NULL DEFAULT 'SPREADSHEET',
ADD COLUMN     "openingBalance" DECIMAL(14,2),
ADD COLUMN     "periodEnd" DATE,
ADD COLUMN     "periodStart" DATE;

-- CreateIndex
CREATE UNIQUE INDEX "ImportBatch_userId_fileHash_key" ON "ImportBatch"("userId", "fileHash");

-- AddForeignKey
ALTER TABLE "CreditCardStatement" ADD CONSTRAINT "CreditCardStatement_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

