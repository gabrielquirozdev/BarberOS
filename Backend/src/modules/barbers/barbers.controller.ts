import type { Request, Response } from "express";
import * as servicio from "./barbers.service";
import {
  esquemaActualizarBarbero, esquemaAsignaciones, esquemaCrearBarbero, esquemaIdBarbero,
  esquemaPaginacionBarberos, opcionesValidacion,
} from "./barbers.schemas";

export async function listar(s: Request, r: Response) {
  r.json(await servicio.listarBarberos(esquemaPaginacionBarberos.parse(s.query, opcionesValidacion)));
}
export async function listarAdministrativos(s: Request, r: Response) {
  r.json(await servicio.listarBarberos(esquemaPaginacionBarberos.parse(s.query, opcionesValidacion), true));
}
export async function consultar(s: Request, r: Response) {
  const { id } = esquemaIdBarbero.parse(s.params, opcionesValidacion);
  r.json({ datos: await servicio.obtenerBarbero(id) });
}
export async function consultarAdministrativo(s: Request, r: Response) {
  const { id } = esquemaIdBarbero.parse(s.params, opcionesValidacion);
  r.json({ datos: await servicio.obtenerBarbero(id, true) });
}
export async function crear(s: Request, r: Response) {
  const datos = esquemaCrearBarbero.parse(s.body, opcionesValidacion);
  const perfil = await servicio.crearBarbero(datos);
  r.location(`${s.baseUrl}/${perfil.id}`).status(201).json({ datos: perfil });
}
export async function actualizar(s: Request, r: Response) {
  const { id } = esquemaIdBarbero.parse(s.params, opcionesValidacion);
  const datos = esquemaActualizarBarbero.parse(s.body, opcionesValidacion);
  r.json({ datos: await servicio.actualizarBarbero(id, datos) });
}
export async function desactivar(s: Request, r: Response) {
  const { id } = esquemaIdBarbero.parse(s.params, opcionesValidacion);
  await servicio.desactivarBarbero(id); r.status(204).end();
}
export async function servicios(s: Request, r: Response) {
  const { id } = esquemaIdBarbero.parse(s.params, opcionesValidacion);
  r.json({ datos: await servicio.listarServiciosBarbero(id) });
}
export async function asignar(s: Request, r: Response) {
  const { id } = esquemaIdBarbero.parse(s.params, opcionesValidacion);
  const { serviceIds } = esquemaAsignaciones.parse(s.body, opcionesValidacion);
  await servicio.asignarServicios(id, serviceIds);
  r.json({ datos: await servicio.listarServiciosBarbero(id) });
}
