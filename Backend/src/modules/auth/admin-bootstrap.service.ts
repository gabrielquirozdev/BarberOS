import { argon2id, hash } from "argon2";
import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../../shared/db/connection";
import { esquemaAdministradorInicial, type DatosAdministradorInicial } from "./auth.schemas";

export class ErrorAdministradorInicial extends Error {}

export async function crearAdministradorInicial(entrada: DatosAdministradorInicial) {
  const datos = esquemaAdministradorInicial.parse(entrada);
  const passwordHash = await hash(datos.password, {
    type: argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1,
  });
  try {
    return await prisma.$transaction(async (tx) => {
      // Mismo bloqueo para todas las ejecuciones de este comando en esta base.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(714066800)`;
      const existente = await tx.user.findFirst({
        where: { enabled: true, role: { name: "ADMIN" } },
        select: { id: true },
      });
      if (existente) {
        throw new ErrorAdministradorInicial("Ya existe un administrador activo. No se creó ni modificó ninguna cuenta.");
      }
      const rol = await tx.role.findUnique({ where: { name: "ADMIN" }, select: { id: true } });
      if (!rol) throw new ErrorAdministradorInicial("Falta el rol ADMIN. Revisá los datos iniciales.");
      const correoExistente = await tx.user.findUnique({
        where: { email: datos.email }, select: { id: true },
      });
      if (correoExistente) throw new ErrorAdministradorInicial("El email ya existe. No se modificó la cuenta.");
      return await tx.user.create({
        data: {
          name: datos.name,
          surname: datos.surname,
          email: datos.email,
          phone: datos.phone ?? null,
          passwordHash,
          roleId: rol.id,
        },
        select: { id: true },
      });
    }, { maxWait: 5000, timeout: 10000 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ErrorAdministradorInicial("El email ya existe. No se modificó la cuenta.");
    }
    throw error;
  }
}
