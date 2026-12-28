import { PrismaClient } from "@prisma/client";

/** Limpia los contadores de rate limiting para que las corridas repetidas de E2E no se bloqueen. */
export default async function globalSetup() {
  const db = new PrismaClient();
  try {
    await db.rateLimit.deleteMany();
  } finally {
    await db.$disconnect();
  }
}
