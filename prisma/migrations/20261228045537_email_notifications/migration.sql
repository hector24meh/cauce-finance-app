-- CreateEnum
CREATE TYPE "EmailProvider" AS ENUM ('GMAIL');

-- CreateEnum
CREATE TYPE "EmailConnectionStatus" AS ENUM ('ACTIVE', 'ERROR');

-- CreateEnum
CREATE TYPE "EmailMessageSource" AS ENUM ('GMAIL', 'UPLOAD');

-- CreateEnum
CREATE TYPE "EmailMessageStatus" AS ENUM ('PENDING_REVIEW', 'IMPORTED', 'IGNORED', 'UNPARSED');

-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "debitLastFour" CHAR(4);

-- CreateTable
CREATE TABLE "EmailConnection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" "EmailProvider" NOT NULL,
    "emailAddress" VARCHAR(254) NOT NULL,
    "encryptedRefreshToken" TEXT NOT NULL,
    "status" "EmailConnectionStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastError" VARCHAR(300),
    "lastSyncAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "EmailConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailMessage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "connectionId" TEXT,
    "source" "EmailMessageSource" NOT NULL,
    "externalId" VARCHAR(300) NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL,
    "fromAddress" VARCHAR(254) NOT NULL,
    "subject" VARCHAR(300) NOT NULL,
    "bank" VARCHAR(40),
    "direction" "TransactionType",
    "amount" DECIMAL(14,2),
    "date" DATE,
    "merchant" VARCHAR(120),
    "lastFour" CHAR(4),
    "snippet" VARCHAR(500) NOT NULL,
    "confidence" INTEGER NOT NULL DEFAULT 0,
    "suggestedAccountId" TEXT,
    "status" "EmailMessageStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "transactionId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "EmailMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailConnection_userId_provider_emailAddress_key" ON "EmailConnection"("userId", "provider", "emailAddress");

-- CreateIndex
CREATE UNIQUE INDEX "EmailMessage_transactionId_key" ON "EmailMessage"("transactionId");

-- CreateIndex
CREATE INDEX "EmailMessage_userId_status_receivedAt_idx" ON "EmailMessage"("userId", "status", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "EmailMessage_userId_externalId_key" ON "EmailMessage"("userId", "externalId");

-- AddForeignKey
ALTER TABLE "EmailConnection" ADD CONSTRAINT "EmailConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "EmailConnection"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_suggestedAccountId_fkey" FOREIGN KEY ("suggestedAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Reglas de integridad
ALTER TABLE "Account" ADD CONSTRAINT "account_debit_last_four" CHECK ("debitLastFour" IS NULL OR "debitLastFour" ~ '^[0-9]{4}$');
ALTER TABLE "EmailMessage" ADD CONSTRAINT "email_amount_positive" CHECK ("amount" IS NULL OR "amount" > 0);
ALTER TABLE "EmailMessage" ADD CONSTRAINT "email_confidence_range" CHECK ("confidence" BETWEEN 0 AND 100);
ALTER TABLE "EmailMessage" ADD CONSTRAINT "email_last_four" CHECK ("lastFour" IS NULL OR "lastFour" ~ '^[0-9]{4}$');
