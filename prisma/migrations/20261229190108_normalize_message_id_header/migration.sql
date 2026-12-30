-- This is an empty migration.-- Normaliza Message-ID guardados antes (sin < >, sin espacios, en minúsculas) para deduplicar entre fuentes.
UPDATE "EmailMessage" SET "messageIdHeader" = lower(btrim("messageIdHeader", '<> ')) WHERE "messageIdHeader" IS NOT NULL;
