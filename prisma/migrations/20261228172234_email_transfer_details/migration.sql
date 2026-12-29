-- AlterTable
ALTER TABLE "EmailMessage" ADD COLUMN     "counterpartyBank" VARCHAR(60),
ADD COLUMN     "flow" VARCHAR(3);

ALTER TABLE "EmailMessage" ADD CONSTRAINT "email_flow_values" CHECK ("flow" IS NULL OR "flow" IN ('in', 'out'));
