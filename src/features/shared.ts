import "server-only";
import { Prisma } from "@prisma/client";
import { logger } from "@/lib/logger";
import { type ActionResult, DomainError, fail } from "@/types/action";

/**
 * Envoltura común de Server Actions: traduce errores de dominio a mensajes seguros
 * y registra los inesperados sin filtrar detalles al cliente.
 */
export async function runAction<T>(name: string, fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (error) {
    // redirect()/notFound() de Next lanzan errores especiales que deben propagarse.
    if (error && typeof error === "object" && "digest" in error && String((error as { digest: unknown }).digest).startsWith("NEXT_")) {
      throw error;
    }
    if (error instanceof DomainError) return fail(error.message);
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") return fail("Ya existe un registro con esos datos");
      if (error.code === "P2003") return fail("El registro está en uso por otros datos y no puede modificarse así");
      if (error.code === "P2025") return fail("Registro no encontrado");
    }
    logger.error(`${name}.failed`, { error });
    return fail("Ocurrió un error inesperado. Intenta de nuevo.");
  }
}
