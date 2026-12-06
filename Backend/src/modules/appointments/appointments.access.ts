import { createHash, randomBytes } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import { ErrorDominio } from "../../shared/errors/domain.error";
export function huella(valor: string) { return createHash("sha256").update(valor).digest("hex"); }
export async function emitirAcceso(tx: Prisma.TransactionClient, appointmentId: string, expiresAt: Date) {
  if (expiresAt <= new Date()) throw new ErrorDominio("GESTION_EXPIRADA", 409, "El plazo de gestión expiró. Contactá a la barbería; no se creó otra reserva.");
  if (await tx.appointmentAccessToken.count({ where: { appointmentId } }) >= 32) {
    throw new ErrorDominio("LIMITE_RECUPERACION", 409, "Se alcanzó el límite de recuperación. Contactá a la barbería; no se creó otra reserva.");
  }
  const token = randomBytes(32).toString("base64url");
  await tx.appointmentAccessToken.create({ data: { appointmentId, tokenHash: huella(token), expiresAt } });
  return token;
}
export async function comprobarAcceso(tx: Prisma.TransactionClient, id: string, token: string) {
  const acceso = await tx.appointmentAccessToken.findFirst({
    where: { appointmentId: id, tokenHash: huella(token), expiresAt: { gt: new Date() } },
    select: { id: true },
  });
  if (!acceso) throw new ErrorDominio("TURNO_NO_ENCONTRADO", 404, "Reserva no encontrada.");
}
export function esSolapamiento(error: unknown): boolean {
  const vistos = new Set<unknown>();
  function buscar(valor: unknown, profundidad = 0): boolean {
    if (valor === "23P01" || (typeof valor === "string" && valor.includes("appointments_no_overlap"))) return true;
    if (!valor || typeof valor !== "object" || vistos.has(valor) || profundidad > 7) return false;
    vistos.add(valor);
    return Object.getOwnPropertyNames(valor).some((key) => buscar((valor as Record<string, unknown>)[key], profundidad + 1));
  }
  return buscar(error);
}
