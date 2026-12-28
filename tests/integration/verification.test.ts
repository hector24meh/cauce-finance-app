import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { sha256 } from "@/lib/auth/crypto";
import { createVerificationCode, sendVerificationCode, verifyEmailCode } from "@/services/verification-service";
import { createUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

async function unverifiedUser(email: string) {
  const u = await createUser(email);
  return db.user.update({ where: { id: u.id }, data: { emailVerifiedAt: null } });
}

describe("verificación de correo con código", () => {
  it("activa la cuenta con el código correcto; el código es de un solo uso", async () => {
    const u = await unverifiedUser("v1@test.mx");
    const code = await createVerificationCode(u.id);
    expect(code).toMatch(/^\d{6}$/);
    const stored = await db.emailVerificationCode.findFirstOrThrow({ where: { userId: u.id } });
    expect(stored.codeHash).toBe(sha256(`${u.id}:${code}`));
    expect(stored.codeHash).not.toContain(code);

    await verifyEmailCode(u.id, code);
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).emailVerifiedAt).not.toBeNull();
    await expect(verifyEmailCode(u.id, code)).rejects.toThrow("No hay un código activo");
  });

  it("limita intentos, invalida códigos anteriores y respeta la expiración", async () => {
    const u = await unverifiedUser("v2@test.mx");
    const first = await createVerificationCode(u.id);
    const second = await createVerificationCode(u.id);
    if (first !== second) await expect(verifyEmailCode(u.id, first)).rejects.toThrow("incorrecto"); // el anterior ya no sirve

    const wrong = second === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i++) await expect(verifyEmailCode(u.id, wrong)).rejects.toThrow("incorrecto");
    await expect(verifyEmailCode(u.id, second)).rejects.toThrow("Se agotaron"); // 5 intentos fallidos agotan el código
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).emailVerifiedAt).toBeNull();

    const third = await createVerificationCode(u.id);
    await db.emailVerificationCode.updateMany({ where: { userId: u.id, consumedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(verifyEmailCode(u.id, third)).rejects.toThrow("expiró");
  });

  it("envía el código por correo con espera entre reenvíos", async () => {
    const u = await unverifiedUser("v3@test.mx");
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    await sendVerificationCode(u.id, { skipCooldown: true });
    const printed = info.mock.calls.map((c) => String(c[0])).join("\n");
    expect(printed).toContain("Para: v3@test.mx");
    expect(printed).toMatch(/es tu código para activar Cauce/);
    await expect(sendVerificationCode(u.id)).rejects.toThrow(/Espera \d+ s/);
    info.mockRestore();

    await db.user.update({ where: { id: u.id }, data: { emailVerifiedAt: new Date() } });
    await expect(sendVerificationCode(u.id, { skipCooldown: true })).rejects.toThrow("ya está verificado");
  });

  it("un código no sirve para otro usuario", async () => {
    const a = await unverifiedUser("a@test.mx");
    const b = await unverifiedUser("b@test.mx");
    const codeA = await createVerificationCode(a.id);
    await createVerificationCode(b.id);
    await expect(verifyEmailCode(b.id, codeA)).rejects.toThrow(/incorrecto|No hay/);
  });
});
