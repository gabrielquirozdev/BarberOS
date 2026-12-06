import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../../shared/db/connection";
import { bloquearPerfil, comprobarCuenta } from "../../shared/db/barber-lock";
import { ErrorDominio } from "../../shared/errors/domain.error";
import { comprobarSinTurnosFuturos } from "../../shared/db/appointment-guards";
import type { DatosActualizarBarbero, DatosCrearBarbero, PaginacionBarberos } from "./barbers.schemas";

export const filtroBarberoPublico = {
  active: true,
  user: { enabled: true, role: { name: { in: ["ADMIN", "BARBER"] } } },
} satisfies Prisma.BarberProfileWhereInput;
const camposPublicos = {
  id: true, displayName: true, bio: true, active: true, createdAt: true, updatedAt: true,
} satisfies Prisma.BarberProfileSelect;
const camposAdministrativos = { ...camposPublicos, userId: true, scheduleVersion: true };

function traducir(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") throw new ErrorDominio("PERFIL_DUPLICADO", 409, "La cuenta ya tiene un perfil de barbero.");
    if (error.code === "P2003") throw new ErrorDominio("REFERENCIA_INEXISTENTE", 400, "La cuenta o servicio indicado no existe.");
  }
  throw error;
}

export async function listarBarberos({ pagina, limite }: PaginacionBarberos, administrativo = false) {
  const where = administrativo ? {} : filtroBarberoPublico;
  const [barberos, total] = await prisma.$transaction([
    prisma.barberProfile.findMany({
      where, select: administrativo ? camposAdministrativos : camposPublicos,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (pagina - 1) * limite, take: limite,
    }),
    prisma.barberProfile.count({ where }),
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  return { datos: barberos, paginacion: { pagina, limite, total, totalPaginas: Math.ceil(total / limite) } };
}

export async function obtenerBarbero(id: string, administrativo = false) {
  const perfil = await prisma.barberProfile.findFirst({
    where: { id, ...(administrativo ? {} : filtroBarberoPublico) },
    select: administrativo ? camposAdministrativos : camposPublicos,
  });
  if (!perfil) throw new ErrorDominio("BARBERO_NO_ENCONTRADO", 404, "Barbero inexistente o desactivado.");
  return perfil;
}

export async function crearBarbero(datos: DatosCrearBarbero) {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${datos.userId}::uuid FOR UPDATE`;
      const user = await tx.user.findUnique({
        where: { id: datos.userId }, select: { enabled: true, role: { select: { name: true } } },
      });
      if (!user) throw new ErrorDominio("CUENTA_INEXISTENTE", 400, "La cuenta indicada no existe.");
      comprobarCuenta({ user });
      return tx.barberProfile.create({
        data: { userId: datos.userId, displayName: datos.displayName, bio: datos.bio ?? null },
        select: camposAdministrativos,
      });
    });
  } catch (error) { traducir(error); }
}

export async function actualizarBarbero(id: string, datos: DatosActualizarBarbero) {
  return prisma.$transaction(async (tx) => {
    const perfil = await bloquearPerfil(tx, id, true);
    if (datos.active !== false) comprobarCuenta(perfil);
    if (datos.active === false && perfil.active) await comprobarSinTurnosFuturos(tx, id);
    const cambios: Prisma.BarberProfileUpdateInput = {};
    if (datos.displayName !== undefined) cambios.displayName = datos.displayName;
    if (datos.bio !== undefined) cambios.bio = datos.bio;
    if (datos.active !== undefined) cambios.active = datos.active;
    return tx.barberProfile.update({ where: { id }, data: cambios, select: camposAdministrativos });
  });
}

export async function desactivarBarbero(id: string) {
  await prisma.$transaction(async (tx) => {
    await bloquearPerfil(tx, id);
    await comprobarSinTurnosFuturos(tx, id);
    await tx.barberProfile.update({ where: { id }, data: { active: false } });
  });
}

export async function listarServiciosBarbero(id: string) {
  return prisma.$transaction(async (tx) => {
    const perfil = await tx.barberProfile.findFirst({ where: { id, ...filtroBarberoPublico }, select: { id: true } });
    if (!perfil) throw new ErrorDominio("BARBERO_NO_ENCONTRADO", 404, "Barbero inexistente o desactivado.");
    const asignaciones = await tx.barberService.findMany({
      where: { barberId: id, active: true, service: { active: true } },
      select: { service: { select: { id: true, name: true, description: true, price: true, durationMin: true } } },
      orderBy: { service: { name: "asc" } },
    });
    return asignaciones.map(({ service }) => ({ ...service, price: service.price.toFixed(2) }));
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export async function asignarServicios(id: string, serviceIds: string[]) {
  await prisma.$transaction(async (tx) => {
    const perfil = await bloquearPerfil(tx, id); comprobarCuenta(perfil);
    const cantidad = await tx.service.count({ where: { id: { in: serviceIds }, active: true } });
    if (cantidad !== serviceIds.length) {
      throw new ErrorDominio("SERVICIO_NO_DISPONIBLE", 400, "Todos los servicios deben existir y estar activos.");
    }
    await tx.barberService.updateMany({ where: { barberId: id, active: true }, data: { active: false } });
    for (const serviceId of serviceIds) {
      await tx.barberService.upsert({
        where: { barberId_serviceId: { barberId: id, serviceId } },
        create: { barberId: id, serviceId }, update: { active: true },
      });
    }
    await tx.barberProfile.update({ where: { id }, data: { scheduleVersion: { increment: 1 } } });
  }, { timeout: 10000 });
}
