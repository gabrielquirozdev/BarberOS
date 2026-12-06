import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../../shared/db/connection";
import { bloquearPerfil, comprobarCuenta } from "../../shared/db/barber-lock";
import { ErrorDominio } from "../../shared/errors/domain.error";
import { horaMinuto, instanteLocal, sumarDias, ZONA_BARBERIA } from "../../shared/utils/dates";
import { consultarDisponibilidadTurnos } from "../appointments/appointments.availability";
import { comprobarBloqueoSinTurnos, comprobarSemanaConTurnos } from "../../shared/db/appointment-guards";
import type { CambiosBloqueo, DatosBloqueo, Rango, Semana } from "./schedules.schemas";

function convertirLocal(fecha: string, minuto = 0) {
  try { return instanteLocal(fecha, minuto); } catch (error) {
    if (error instanceof RangeError) throw new ErrorDominio("HORA_LOCAL_INVALIDA", 400, "La fecha u hora local no existe en la zona de la barbería.");
    throw error;
  }
}
function rangoInstantes(rango: Rango) {
  return { inicio: convertirLocal(rango.from), fin: convertirLocal(sumarDias(rango.to, 1)) };
}
function serializarIntervalo(dato: { weekday: number; startMinute: number; endMinute: number }) {
  return { weekday: dato.weekday, start: horaMinuto(dato.startMinute), end: horaMinuto(dato.endMinute) };
}
export async function consultarAgenda(id: string, rango: Rango) {
  return prisma.$transaction(async (tx) => {
    const perfil = await tx.barberProfile.findUnique({ where: { id }, select: { id: true, scheduleVersion: true } });
    if (!perfil) throw new ErrorDominio("BARBERO_NO_ENCONTRADO", 404, "Barbero inexistente.");
    const { inicio, fin } = rangoInstantes(rango);
    const intervals = await tx.weeklyWorkInterval.findMany({
      where: { barberId: id, active: true }, orderBy: [{ weekday: "asc" }, { startMinute: "asc" }],
    });
    const blocks = await tx.scheduleBlock.findMany({
      where: { barberId: id, active: true, startsAt: { lt: fin }, endsAt: { gt: inicio } },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    });
    return {
      barberId: id, timeZone: ZONA_BARBERIA, version: perfil.scheduleVersion,
      from: rango.from, to: rango.to, intervals: intervals.map(serializarIntervalo), blocks,
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
export async function consultarAgendaPropia(userId: string, rango: Rango) {
  const perfil = await prisma.barberProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!perfil) throw new ErrorDominio("PERFIL_NO_ENCONTRADO", 404, "La cuenta no tiene un perfil de barbero.");
  return consultarAgenda(perfil.id, rango);
}
export async function configurarSemana(id: string, datos: Semana) {
  await prisma.$transaction(async (tx) => {
    const perfil = await bloquearPerfil(tx, id); comprobarCuenta(perfil);
    if (perfil.scheduleVersion !== datos.version) {
      throw new ErrorDominio("AGENDA_DESACTUALIZADA", 409, "La agenda cambió. Consultala nuevamente antes de guardar.");
    }
    await comprobarSemanaConTurnos(tx, id, datos.intervals);
    await tx.weeklyWorkInterval.updateMany({ where: { barberId: id, active: true }, data: { active: false } });
    for (const dato of datos.intervals) {
      const clave = { barberId: id, ...dato };
      await tx.weeklyWorkInterval.upsert({
        where: { barberId_weekday_startMinute_endMinute: clave },
        create: clave, update: { active: true },
      });
    }
    await tx.barberProfile.update({ where: { id }, data: { scheduleVersion: { increment: 1 } } });
  }, { timeout: 10000 });
}
function tiemposBloqueo(datos: CambiosBloqueo, anterior?: { startsAt: Date; endsAt: Date }) {
  const startsAt = datos.date ? convertirLocal(datos.date)
    : datos.startsAt ? new Date(datos.startsAt) : anterior?.startsAt;
  const endsAt = datos.date ? convertirLocal(sumarDias(datos.date, 1))
    : datos.endsAt ? new Date(datos.endsAt) : anterior?.endsAt;
  if (!startsAt || !endsAt || startsAt >= endsAt
    || endsAt.getTime() - startsAt.getTime() > 31 * 86_400_000
    || startsAt.getUTCFullYear() < 2000 || endsAt.getUTCFullYear() > 2100) {
    throw new ErrorDominio("BLOQUEO_INVALIDO", 400, "El bloqueo debe estar ordenado y durar como máximo 31 días, entre 2000 y 2100.");
  }
  return { startsAt, endsAt };
}
export async function crearBloqueo(id: string, datos: DatosBloqueo) {
  const tiempos = tiemposBloqueo(datos);
  return prisma.$transaction(async (tx) => {
    const perfil = await bloquearPerfil(tx, id); comprobarCuenta(perfil);
    await comprobarBloqueoSinTurnos(tx, id, tiempos.startsAt, tiempos.endsAt);
    const bloqueo = await tx.scheduleBlock.create({
      data: { barberId: id, ...tiempos, kind: datos.kind, reason: datos.reason ?? null },
    });
    await tx.barberProfile.update({ where: { id }, data: { scheduleVersion: { increment: 1 } } });
    return bloqueo;
  });
}
export async function actualizarBloqueo(id: string, blockId: string, datos: CambiosBloqueo) {
  return prisma.$transaction(async (tx) => {
    const perfil = await bloquearPerfil(tx, id); comprobarCuenta(perfil);
    const anterior = await tx.scheduleBlock.findFirst({ where: { id: blockId, barberId: id, active: true } });
    if (!anterior) throw new ErrorDominio("BLOQUEO_NO_ENCONTRADO", 404, "Bloqueo inexistente o desactivado.");
    const tiempos = tiemposBloqueo(datos, anterior);
    const cambios: Prisma.ScheduleBlockUpdateInput = tiempos;
    if (datos.kind !== undefined) cambios.kind = datos.kind;
    if (datos.reason !== undefined) cambios.reason = datos.reason;
    await comprobarBloqueoSinTurnos(tx, id, tiempos.startsAt, tiempos.endsAt);
    const bloqueo = await tx.scheduleBlock.update({ where: { id: blockId }, data: cambios });
    await tx.barberProfile.update({ where: { id }, data: { scheduleVersion: { increment: 1 } } });
    return bloqueo;
  });
}
export async function desactivarBloqueo(id: string, blockId: string) {
  await prisma.$transaction(async (tx) => {
    await bloquearPerfil(tx, id);
    const actual = await tx.scheduleBlock.findFirst({ where: { id: blockId, barberId: id, active: true }, select: { id: true } });
    if (!actual) throw new ErrorDominio("BLOQUEO_NO_ENCONTRADO", 404, "Bloqueo inexistente o desactivado.");
    await tx.scheduleBlock.update({ where: { id: blockId }, data: { active: false } });
    await tx.barberProfile.update({ where: { id }, data: { scheduleVersion: { increment: 1 } } });
  });
}
export async function consultarDisponibilidad(id: string, fecha: string, serviceId: string) {
  try {
    const resultado = await consultarDisponibilidadTurnos(fecha, [serviceId], id);
    return { ...resultado, barberId: id, serviceId, durationMin: resultado.totalDurationMin };
  } catch (error) {
    // Mantener el contrato de la consulta pública por barbero anterior.
    if (error instanceof ErrorDominio && error.codigo === "SERVICIO_NO_DISPONIBLE" && error.estado === 400) {
      throw new ErrorDominio(error.codigo, 404, "El barbero no ofrece ese servicio activo.");
    }
    throw error;
  }
}
