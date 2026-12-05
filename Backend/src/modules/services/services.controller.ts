import type { ErrorRequestHandler, Request, Response } from "express";
import { manejarErrores } from "../../shared/middleware/errorHandler.middleware";
import * as servicioServicios from "./services.service";
import {
  esquemaActualizarServicio,
  esquemaCrearServicio,
  esquemaIdServicio,
  esquemaPaginacionServicios,
  opcionesValidacion,
} from "./services.schemas";

export async function listarServicios(solicitud: Request, respuesta: Response) {
  const paginacion = esquemaPaginacionServicios.parse(solicitud.query, opcionesValidacion);
  respuesta.status(200).json(await servicioServicios.listarServicios(paginacion));
}

export async function obtenerServicio(solicitud: Request, respuesta: Response) {
  const { id } = esquemaIdServicio.parse(solicitud.params, opcionesValidacion);
  respuesta.status(200).json({ datos: await servicioServicios.obtenerServicio(id) });
}

export async function crearServicio(solicitud: Request, respuesta: Response) {
  const datos = esquemaCrearServicio.parse(solicitud.body, opcionesValidacion);
  const servicio = await servicioServicios.crearServicio(datos);
  respuesta.location(`${solicitud.baseUrl}/${servicio.id}`).status(201).json({ datos: servicio });
}

export async function actualizarServicio(solicitud: Request, respuesta: Response) {
  const { id } = esquemaIdServicio.parse(solicitud.params, opcionesValidacion);
  const datos = esquemaActualizarServicio.parse(solicitud.body, opcionesValidacion);
  respuesta.status(200).json({ datos: await servicioServicios.actualizarServicio(id, datos) });
}

export async function desactivarServicio(solicitud: Request, respuesta: Response) {
  const { id } = esquemaIdServicio.parse(solicitud.params, opcionesValidacion);
  await servicioServicios.desactivarServicio(id);
  respuesta.status(204).end();
}

export const manejarErroresServicios: ErrorRequestHandler = (
  error: unknown, solicitud, respuesta, siguiente,
) => {
  if (respuesta.headersSent) {
    siguiente(error);
    return;
  }

  if (error instanceof servicioServicios.ErrorServicios) {
    const estados = { SERVICIO_NO_ENCONTRADO: 404, NOMBRE_SERVICIO_DUPLICADO: 409 };
    respuesta.status(estados[error.codigo]).json({
      error: { codigo: error.codigo, mensaje: error.message },
    });
    return;
  }

  manejarErrores(error, solicitud, respuesta, siguiente);
};
