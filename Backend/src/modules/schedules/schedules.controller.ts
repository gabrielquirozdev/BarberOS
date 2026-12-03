import type { Request, Response } from "express";
import { esquemaIdBarbero } from "../barbers/barbers.schemas";
import { sesionInvalida } from "../auth/auth.errors";
import {
  esquemaActualizarBloqueo, esquemaCrearBloqueo, esquemaDisponibilidad, esquemaIdsBloqueo,
  esquemaRango, esquemaSemana, opcionesValidacion,
} from "./schedules.schemas";
import * as servicio from "./schedules.service";

export async function agenda(s: Request, r: Response) {
  const { id } = esquemaIdBarbero.parse(s.params, opcionesValidacion);
  r.json({ datos: await servicio.consultarAgenda(id, esquemaRango.parse(s.query, opcionesValidacion)) });
}
export async function propia(s: Request, r: Response) {
  if (!s.user) throw sesionInvalida();
  r.json({ datos: await servicio.consultarAgendaPropia(s.user.id, esquemaRango.parse(s.query, opcionesValidacion)) });
}
export async function semana(s: Request, r: Response) {
  const { id } = esquemaIdBarbero.parse(s.params, opcionesValidacion);
  const datos = esquemaSemana.parse(s.body, opcionesValidacion);
  await servicio.configurarSemana(id, datos);
  r.json({ datos: await servicio.consultarAgenda(id, esquemaRango.parse({}, opcionesValidacion)) });
}
export async function bloqueos(s: Request, r: Response) {
  const { id } = esquemaIdBarbero.parse(s.params, opcionesValidacion);
  const resultado = await servicio.consultarAgenda(id, esquemaRango.parse(s.query, opcionesValidacion));
  r.json({ datos: resultado.blocks });
}
export async function crearBloqueo(s: Request, r: Response) {
  const { id } = esquemaIdBarbero.parse(s.params, opcionesValidacion);
  const datos = esquemaCrearBloqueo.parse(s.body, opcionesValidacion);
  const bloqueo = await servicio.crearBloqueo(id, datos);
  r.location(`${s.baseUrl}/${id}/blocks/${bloqueo.id}`).status(201).json({ datos: bloqueo });
}
export async function actualizarBloqueo(s: Request, r: Response) {
  const { id, blockId } = esquemaIdsBloqueo.parse(s.params, opcionesValidacion);
  const datos = esquemaActualizarBloqueo.parse(s.body, opcionesValidacion);
  r.json({ datos: await servicio.actualizarBloqueo(id, blockId, datos) });
}
export async function desactivarBloqueo(s: Request, r: Response) {
  const { id, blockId } = esquemaIdsBloqueo.parse(s.params, opcionesValidacion);
  await servicio.desactivarBloqueo(id, blockId);
  r.status(204).end();
}
export async function disponibilidad(s: Request, r: Response) {
  const { id } = esquemaIdBarbero.parse(s.params, opcionesValidacion);
  const { date, serviceId } = esquemaDisponibilidad.parse(s.query, opcionesValidacion);
  r.json({ datos: await servicio.consultarDisponibilidad(id, date, serviceId) });
}
