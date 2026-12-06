import { createHash } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import { ErrorDominio } from "../../shared/errors/domain.error";
import { diaSemana, fechaLocal, instanteLocal, sumarDias, ZONA_BARBERIA } from "../../shared/utils/dates";
import { fechaReservable } from "../../shared/utils/booking.rules";
import { filtroBarberoPublico } from "../barbers/barbers.service";
import { calcularSlots, PASO_MINUTOS } from "../schedules/availability";
import { prisma } from "../../shared/db/connection";

export async function obtenerCotizacion(tx: Prisma.TransactionClient, serviceIds: string[], bloquear = false) {
  if (bloquear) {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM services WHERE id IN
      (${Prisma.join(serviceIds.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR SHARE`);
  }
  const rows = await tx.service.findMany({
    where: { id: { in: serviceIds }, active: true },
    select: { id: true, name: true, price: true, durationMin: true },
  });
  if (rows.length !== serviceIds.length) {
    throw new ErrorDominio("SERVICIO_NO_DISPONIBLE", 400, "Todos los servicios deben existir y estar activos.");
  }
  const services = serviceIds.map((id) => rows.find((r) => r.id === id)!);
  const totalDurationMin = services.reduce((total, s) => total + s.durationMin, 0);
  if (services.some((s) => s.durationMin <= 0 || s.price.isNegative())
    || totalDurationMin <= 0 || totalDurationMin > 480) {
    throw new ErrorDominio("SELECCION_INVALIDA", 400, "La duración total debe estar entre 1 y 480 minutos y los precios no pueden ser negativos.");
  }
  const totalPrice = services.reduce((total, s) => total.plus(s.price), new Prisma.Decimal(0));
  const quoteVersion = createHash("sha256").update(JSON.stringify(
    services.map((s) => [s.id, s.name, s.price.toFixed(2), s.durationMin]),
  )).digest("hex");
  return { services, totalDurationMin, totalPrice, quoteVersion };
}
export type Cotizacion = Awaited<ReturnType<typeof obtenerCotizacion>>;

export async function slotsBarbero(tx: Prisma.TransactionClient, barberId: string, date: string, quote: Cotizacion, ahora = new Date()) {
  const perfil = await tx.barberProfile.findFirst({
    where: { id: barberId, ...filtroBarberoPublico }, select: { id: true, displayName: true },
  });
  if (!perfil) return null;
  const assigned = await tx.barberService.count({
    where: { barberId, active: true, serviceId: { in: quote.services.map((s) => s.id) }, service: { active: true } },
  });
  if (assigned !== quote.services.length) return null;
  const intervals = await tx.weeklyWorkInterval.findMany({
    where: { barberId, weekday: diaSemana(date), active: true }, select: { startMinute: true, endMinute: true },
  });
  const inicio = instanteLocal(date), fin = instanteLocal(sumarDias(date, 1));
  const blocks = await tx.scheduleBlock.findMany({
    where: { barberId, active: true, startsAt: { lt: fin }, endsAt: { gt: inicio } },
    select: { startsAt: true, endsAt: true },
  });
  const appointments = await tx.appointment.findMany({
    where: { barberId, status: "RESERVED", startsAt: { lt: fin }, endsAt: { gt: inicio } },
    select: { startsAt: true, endsAt: true },
  });
  return { perfil, slots: calcularSlots(date, intervals, [...blocks, ...appointments], quote.totalDurationMin, ahora) };
}

export async function consultarDisponibilidadTurnos(date: string, serviceIds: string[], barberId?: string) {
  if (!fechaReservable(date)) throw new ErrorDominio("FECHA_INVALIDA", 400, "La fecha está fuera de la ventana de 7 días.");
  return prisma.$transaction(async (tx) => {
    const quote = await obtenerCotizacion(tx, serviceIds);
    const candidatos = await tx.barberProfile.findMany({
      where: { ...filtroBarberoPublico, ...(barberId ? { id: barberId } : {}) },
      orderBy: { id: "asc" }, select: { id: true },
    });
    if (barberId && !candidatos.length) throw new ErrorDominio("BARBERO_NO_ENCONTRADO", 404, "Barbero inexistente o desactivado.");
    const slots = new Map<string, { startsAt: string; endsAt: string; barberId: string; barberName: string }>();
    let compatible = false;
    for (const perfil of candidatos) {
      const resultado = await slotsBarbero(tx, perfil.id, date, quote);
      if (!resultado) continue;
      compatible = true;
      for (const slot of resultado.slots) if (!slots.has(slot.startsAt)) {
        slots.set(slot.startsAt, { ...slot, barberId: perfil.id, barberName: resultado.perfil.displayName });
      }
    }
    if (barberId && !compatible) throw new ErrorDominio("SERVICIO_NO_DISPONIBLE", 404, "El barbero no ofrece todos los servicios elegidos.");
    return {
      date, timeZone: ZONA_BARBERIA, quoteVersion: quote.quoteVersion,
      totalDurationMin: quote.totalDurationMin, totalPrice: quote.totalPrice.toFixed(2),
      services: quote.services.map((s) => ({ ...s, price: s.price.toFixed(2) })),
      slotStepMin: PASO_MINUTOS, considersAppointments: true,
      slots: [...slots.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
export function validarInicio(startsAt: Date, ahora = new Date()) {
  if (!fechaReservable(fechaLocal(startsAt), ahora) || startsAt <= ahora) {
    throw new ErrorDominio("FECHA_INVALIDA", 400, "El inicio debe ser futuro y estar dentro de la ventana de 7 días.");
  }
}
