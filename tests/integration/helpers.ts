import { db } from "@/lib/db";
import { parseISODate } from "@/lib/dates";
import { seedDefaultCategories } from "@/services/category-service";

/** Vacía todas las tablas de la BD de prueba. */
export async function resetDb() {
  if (!process.env.DATABASE_URL?.includes("cauce_test")) throw new Error("Las pruebas de integración sólo corren contra cauce_test");
  const tables = await db.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
}

export async function createUser(email: string) {
  const user = await db.user.create({ data: { email, name: "Prueba", passwordHash: "x" } });
  await seedDefaultCategories(user.id);
  return user;
}

export async function createAccount(userId: string, name: string, type: "CHECKING" | "SAVINGS" | "CASH" | "CREDIT_CARD" | "INVESTMENT" | "DIGITAL" = "CHECKING", initialBalance = "0") {
  return db.account.create({
    data: {
      userId,
      name,
      type,
      initialBalance,
      openedOn: parseISODate("2026-01-01"),
      creditCard: type === "CREDIT_CARD" ? { create: { userId, creditLimit: "50000", statementDay: 5, paymentDueDays: 20, annualInterestRate: "45" } } : undefined,
    },
  });
}

export async function category(userId: string, name: string) {
  return db.category.findFirstOrThrow({ where: { userId, name } });
}
