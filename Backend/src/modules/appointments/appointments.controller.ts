import type { Request, Response } from "express";
import { ErrorDominio } from "../../shared/errors/domain.error";
import { sesionInvalida } from "../auth/auth.errors";
import {
  esquemaDisponibilidadTurnos, esquemaEstadoTurno, esquemaFiltrosTurnos, esquemaIdTurno,
  esquemaReserva, esquemaSecreto, opcionesValidacion,
} from "./appointments.schemas";
import { consultarDisponibilidadTurnos } from "./appointments.availability";
import * as servicio from "./appointments.service";
function acceso(s: Request) {
  const resultado = esquemaSecreto.safeParse(s.get("X-Appointment-Token"));
  if (!resultado.success) throw new ErrorDominio("TURNO_NO_ENCONTRADO", 404, "Reserva no encontrada.");
  return resultado.data;
}
async function crear(s: Request, r: Response, actorId: string | null) {
  const datos = esquemaReserva.parse(s.body, opcionesValidacion);
  const clave = esquemaSecreto.parse(s.get("Idempotency-Key"), opcionesValidacion);
  const resultado = await servicio.crearReserva(datos, clave, actorId);
  r.set("Cache-Control", "no-store");
  if (!resultado.replayed) r.location(`/api/public/appointments/${resultado.appointment.id}`);
  r.status(resultado.replayed ? 200 : 201).json({ datos: resultado });
}
export async function crearPublica(s: Request, r: Response) { await crear(s, r, null); }
export async function crearManual(s: Request, r: Response) {
  if (!s.user) throw sesionInvalida();
  await crear(s, r, s.user.id);
}
export async function disponibilidad(s: Request, r: Response) {
  const { date, serviceIds, barberId } = esquemaDisponibilidadTurnos.parse(s.query, opcionesValidacion);
  r.set("Cache-Control", "no-store").json({ datos: await consultarDisponibilidadTurnos(date, serviceIds, barberId) });
}
export async function privada(s: Request, r: Response) {
  const token = acceso(s);
  const { id } = esquemaIdTurno.parse(s.params, opcionesValidacion);
  r.json({ datos: await servicio.consultarPrivada(id, token) });
}
export async function cancelarPublica(s: Request, r: Response) {
  const token = acceso(s);
  const { id } = esquemaIdTurno.parse(s.params, opcionesValidacion);
  r.json({ datos: await servicio.cambiarReserva(id, "CANCELLED", undefined, token) });
}
export async function listar(s: Request, r: Response) {
  r.json(await servicio.listarReservas(esquemaFiltrosTurnos.parse(s.query, opcionesValidacion)));
}
export async function propia(s: Request, r: Response) {
  if (!s.user) throw sesionInvalida();
  r.json(await servicio.listarReservas(esquemaFiltrosTurnos.parse(s.query, opcionesValidacion), s.user.id));
}
export async function consultar(s: Request, r: Response) {
  const { id } = esquemaIdTurno.parse(s.params, opcionesValidacion);
  r.json({ datos: await servicio.consultarInterna(id) });
}
export async function estado(s: Request, r: Response) {
  if (!s.user) throw sesionInvalida();
  const { id } = esquemaIdTurno.parse(s.params, opcionesValidacion);
  const { status } = esquemaEstadoTurno.parse(s.body, opcionesValidacion);
  r.json({ datos: await servicio.cambiarReserva(id, status, s.user) });
}
export async function cancelarAdmin(s: Request, r: Response) {
  if (!s.user) throw sesionInvalida();
  const { id } = esquemaIdTurno.parse(s.params, opcionesValidacion);
  r.json({ datos: await servicio.cambiarReserva(id, "CANCELLED", s.user) });
}
