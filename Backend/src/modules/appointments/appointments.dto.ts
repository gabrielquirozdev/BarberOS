import { Prisma } from "../../generated/prisma/client";
export const incluirDetalle = {
  barber: { select: { id: true, displayName: true, userId: true } },
  services: { orderBy: { position: "asc" } },
} as const;
export type TurnoDetallado = Prisma.AppointmentGetPayload<{ include: typeof incluirDetalle }>;
export function turnoPublico(turno: TurnoDetallado) {
  return {
    id: turno.id, clientName: turno.clientName, clientPhone: "***" + turno.clientPhone.slice(-4),
    barber: { id: turno.barber.id, displayName: turno.barber.displayName },
    startsAt: turno.startsAt, endsAt: turno.endsAt, status: turno.status,
    totalDurationMin: turno.totalDurationMin, totalPrice: turno.totalPrice.toFixed(2),
    services: turno.services.map((s) => ({
      serviceId: s.serviceId, name: s.nameSnapshot, price: s.priceSnapshot.toFixed(2),
      durationMin: s.durationSnapshot, position: s.position,
    })),
    createdAt: turno.createdAt, cancelledAt: turno.cancelledAt,
  };
}
export function turnoInterno(turno: TurnoDetallado) {
  return { ...turnoPublico(turno), clientPhone: turno.clientPhone, notes: turno.notes, createdByUserId: turno.createdByUserId };
}
