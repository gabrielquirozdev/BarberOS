import { Prisma } from "../../generated/prisma/client";
import { ErrorDominio } from "../errors/domain.error";

export async function bloquearPerfil(tx: Prisma.TransactionClient, id: string, permitirInactivo = false) {
  await tx.$queryRaw`SELECT id FROM barber_profiles WHERE id = ${id}::uuid FOR UPDATE`;
  const perfil = await tx.barberProfile.findUnique({
    where: { id },
    include: { user: { select: { id: true, enabled: true, role: { select: { name: true } } } } },
  });
  if (!perfil || (!permitirInactivo && !perfil.active)) {
    throw new ErrorDominio("BARBERO_NO_ENCONTRADO", 404, "Barbero inexistente o desactivado.");
  }
  return perfil;
}
export function comprobarCuenta(perfil: { user: { enabled: boolean; role: { name: string } } }) {
  if (!perfil.user.enabled || !["ADMIN", "BARBER"].includes(perfil.user.role.name)) {
    throw new ErrorDominio("CUENTA_NO_ELEGIBLE", 409, "El perfil requiere una cuenta ADMIN o BARBER habilitada.");
  }
}
