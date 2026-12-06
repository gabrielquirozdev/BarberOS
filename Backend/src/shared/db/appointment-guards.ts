import type { Prisma } from "../../generated/prisma/client";
import { ErrorDominio } from "../errors/domain.error";
import { diaSemana, fechaLocal, instanteLocal } from "../utils/dates";

export async function comprobarSinTurnosFuturos(tx: Prisma.TransactionClient, barberId: string) {
  if (await tx.appointment.count({ where: { barberId, status: "RESERVED", endsAt: { gt: new Date() } } })) {
    throw new ErrorDominio("TURNOS_AFECTADOS", 409, "Hay reservas pendientes. Resolvelas antes de desactivar el perfil.");
  }
}
export async function comprobarBloqueoSinTurnos(tx: Prisma.TransactionClient, barberId: string, startsAt: Date, endsAt: Date) {
  if (await tx.appointment.count({
    where: { barberId, status: "RESERVED", endsAt: { gt: new Date() }, AND: [
      { startsAt: { lt: endsAt } }, { endsAt: { gt: startsAt } },
    ] },
  })) throw new ErrorDominio("TURNOS_AFECTADOS", 409, "El bloqueo se superpone con reservas pendientes.");
}
export async function comprobarSemanaConTurnos(
  tx: Prisma.TransactionClient, barberId: string,
  intervals: { weekday: number; startMinute: number; endMinute: number }[],
) {
  const turnos = await tx.appointment.findMany({
    where: { barberId, status: "RESERVED", endsAt: { gt: new Date() } },
    select: { startsAt: true, endsAt: true },
  });
  for (const turno of turnos) {
    const fecha = fechaLocal(turno.startsAt);
    const jornada = intervals.filter((i) => i.weekday === diaSemana(fecha)).sort((a, b) => a.startMinute - b.startMinute);
    let cursor = turno.startsAt.getTime();
    for (const intervalo of jornada) {
      const inicio = instanteLocal(fecha, intervalo.startMinute).getTime();
      const fin = instanteLocal(fecha, intervalo.endMinute).getTime();
      if (inicio <= cursor && fin > cursor) cursor = fin;
    }
    if (cursor < turno.endsAt.getTime()) {
      throw new ErrorDominio("TURNOS_AFECTADOS", 409, "La nueva jornada dejaría reservas pendientes fuera de horario.");
    }
  }
}
