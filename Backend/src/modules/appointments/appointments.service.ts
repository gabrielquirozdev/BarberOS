import { Prisma } from "../../generated/prisma/client";
import { prisma } from "../../shared/db/connection";
import { bloquearPerfil, comprobarCuenta } from "../../shared/db/barber-lock";
import { ErrorDominio } from "../../shared/errors/domain.error";
import { fechaLocal, instanteLocal, sumarDias } from "../../shared/utils/dates";
import { filtroBarberoPublico } from "../barbers/barbers.service";
import { obtenerCotizacion, slotsBarbero, validarInicio } from "./appointments.availability";
import { comprobarAcceso, emitirAcceso, esSolapamiento, huella } from "./appointments.access";
import { incluirDetalle, turnoInterno, turnoPublico } from "./appointments.dto";
import type { DatosReserva, FiltrosTurnos } from "./appointments.schemas";

export async function crearReserva(datos: DatosReserva, clave: string, actorId: string | null) {
  const requestKeyHash = huella(clave);
  const requestPayloadHash = huella(JSON.stringify({ ...datos, startsAt: datos.startsAt.toISOString(), actorId }));
  try {
    return await prisma.$transaction(async (tx) => {
      // Serializa también reintentos simultáneos en modo "cualquier barbero".
      const cerrojo = parseInt(requestKeyHash.slice(0, 8), 16) | 0;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(42751, ${cerrojo}::int)`;
      const anterior = await tx.appointment.findUnique({ where: { requestKeyHash }, include: incluirDetalle });
      if (anterior) {
        if (anterior.requestPayloadHash !== requestPayloadHash) {
          throw new ErrorDominio("IDEMPOTENCIA_INCOMPATIBLE", 409, "La clave ya se usó con datos distintos.");
        }
        const managementToken = await emitirAcceso(tx, anterior.id, anterior.managementExpiresAt);
        return { appointment: turnoPublico(anterior), managementToken, managementExpiresAt: anterior.managementExpiresAt, replayed: true };
      }
      validarInicio(datos.startsAt);
      const cotizacionInicial = await obtenerCotizacion(tx, datos.serviceIds);
      if (cotizacionInicial.quoteVersion !== datos.quoteVersion) throw new ErrorDominio("CATALOGO_CAMBIADO", 409, "El catálogo cambió. Consultá nuevamente los servicios y precios.");
      const candidatos = await tx.barberProfile.findMany({
        where: { ...filtroBarberoPublico, ...(datos.barberId ? { id: datos.barberId } : {}) },
        orderBy: { id: "asc" }, select: { id: true },
      });
      if (datos.barberId && !candidatos.length) throw new ErrorDominio("BARBERO_NO_ENCONTRADO", 404, "Barbero inexistente o desactivado.");
      for (const candidato of candidatos) {
        const perfil = await bloquearPerfil(tx, candidato.id, true);
        if (!perfil.active) continue;
        try { comprobarCuenta(perfil); } catch (error) { if (!datos.barberId) continue; throw error; }
        const quote = await obtenerCotizacion(tx, datos.serviceIds, true);
        if (quote.quoteVersion !== datos.quoteVersion) throw new ErrorDominio("CATALOGO_CAMBIADO", 409, "El catálogo cambió. Consultá nuevamente los servicios y precios.");
        validarInicio(datos.startsAt);
        const disponibilidad = await slotsBarbero(tx, perfil.id, fechaLocal(datos.startsAt), quote);
        if (!disponibilidad?.slots.some((slot) => slot.startsAt === datos.startsAt.toISOString())) continue;
        const endsAt = new Date(datos.startsAt.getTime() + quote.totalDurationMin * 60000);
        const managementExpiresAt = new Date(endsAt.getTime() + 24 * 3600000);
        const turno = await tx.appointment.create({
          data: {
            clientName: datos.clientName, clientPhone: datos.clientPhone, notes: datos.notes,
            barberId: perfil.id, createdByUserId: actorId, startsAt: datos.startsAt, endsAt,
            totalDurationMin: quote.totalDurationMin, totalPrice: quote.totalPrice,
            requestKeyHash, requestPayloadHash, managementExpiresAt,
            services: { create: quote.services.map((s, position) => ({
              serviceId: s.id, position: position + 1, nameSnapshot: s.name,
              priceSnapshot: s.price, durationSnapshot: s.durationMin,
            })) },
          }, include: incluirDetalle,
        });
        const managementToken = await emitirAcceso(tx, turno.id, managementExpiresAt);
        return { appointment: turnoPublico(turno), managementToken, managementExpiresAt, replayed: false };
      }
      throw new ErrorDominio("HORARIO_OCUPADO", 409, "No hay un barbero compatible disponible en ese horario.");
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15000 });
  } catch (error) {
    if (esSolapamiento(error)) throw new ErrorDominio("HORARIO_OCUPADO", 409, "El horario ya fue ocupado. Consultá nuevamente la disponibilidad.");
    throw error;
  }
}

export async function consultarPrivada(id: string, token: string) {
  return prisma.$transaction(async (tx) => {
    await comprobarAcceso(tx, id, token);
    const turno = await tx.appointment.findUnique({ where: { id }, include: incluirDetalle });
    if (!turno) throw new ErrorDominio("TURNO_NO_ENCONTRADO", 404, "Reserva no encontrada.");
    return turnoPublico(turno);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
export async function consultarInterna(id: string) {
  const turno = await prisma.appointment.findUnique({ where: { id }, include: incluirDetalle });
  if (!turno) throw new ErrorDominio("TURNO_NO_ENCONTRADO", 404, "Reserva no encontrada.");
  return turnoInterno(turno);
}
export async function listarReservas(filtros: FiltrosTurnos, userId?: string) {
  let barberId = filtros.barberId;
  if (userId) {
    if (barberId) throw new ErrorDominio("FILTRO_NO_PERMITIDO", 400, "La agenda propia no admite otro barbero.");
    const perfil = await prisma.barberProfile.findUnique({ where: { userId }, select: { id: true } });
    if (!perfil) throw new ErrorDominio("PERFIL_NO_ENCONTRADO", 404, "La cuenta no tiene perfil de barbero.");
    barberId = perfil.id;
  }
  const where: Prisma.AppointmentWhereInput = {
    startsAt: { gte: instanteLocal(filtros.from), lt: instanteLocal(sumarDias(filtros.to, 1)) },
    ...(barberId ? { barberId } : {}), ...(filtros.status ? { status: filtros.status } : {}),
  };
  const [turnos, total] = await prisma.$transaction([
    prisma.appointment.findMany({ where, include: incluirDetalle, orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      skip: (filtros.pagina - 1) * filtros.limite, take: filtros.limite }),
    prisma.appointment.count({ where }),
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  return { datos: turnos.map(turnoInterno),
    paginacion: { pagina: filtros.pagina, limite: filtros.limite, total, totalPaginas: Math.ceil(total / filtros.limite) } };
}
export async function cambiarReserva(
  id: string,
  accion: "CANCELLED" | "COMPLETED" | "NO_SHOW",
  usuario?: { id: string; role: { name: string } },
  token?: string,
) {
  const referencia = await prisma.appointment.findUnique({ where: { id }, select: { barberId: true } });
  if (!referencia) throw new ErrorDominio("TURNO_NO_ENCONTRADO", 404, "Reserva no encontrada.");
  return prisma.$transaction(async (tx) => {
    const perfil = await bloquearPerfil(tx, referencia.barberId, true);
    if (token) await comprobarAcceso(tx, id, token);
    else if (!usuario || (usuario.role.name !== "ADMIN" && !(usuario.role.name === "BARBER" && perfil.user.id === usuario.id))) {
      throw new ErrorDominio("SIN_PERMISOS", 403, "No podés gestionar reservas ajenas.");
    }
    const turno = await tx.appointment.findUniqueOrThrow({ where: { id }, include: incluirDetalle });
    if (turno.status === accion) return token ? turnoPublico(turno) : turnoInterno(turno);
    if (turno.status !== "RESERVED") throw new ErrorDominio("ESTADO_INVALIDO", 409, "La reserva ya está en un estado final.");
    const ahora = new Date();
    if (accion === "CANCELLED" ? turno.startsAt <= ahora : turno.endsAt > ahora) {
      throw new ErrorDominio("TRANSICION_NO_PERMITIDA", 409,
        accion === "CANCELLED" ? "Solo se puede cancelar antes del inicio." : "El turno debe haber finalizado.");
    }
    const actualizado = await tx.appointment.update({
      where: { id }, data: { status: accion, statusChangedAt: ahora, ...(accion === "CANCELLED" ? { cancelledAt: ahora } : {}) },
      include: incluirDetalle,
    });
    return token ? turnoPublico(actualizado) : turnoInterno(actualizado);
  });
}
