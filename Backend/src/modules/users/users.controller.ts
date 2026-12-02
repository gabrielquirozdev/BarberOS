import type { ErrorRequestHandler, Request, Response } from "express";
import { manejarErrores } from "../../shared/middleware/errorHandler.middleware";
import * as servicioUsuarios from "./users.service";
import { ErrorAutenticacion } from "../auth/auth.errors";
import {
  esquemaActualizarUsuario,
  esquemaCrearUsuario,
  esquemaIdUsuario,
  esquemaPaginacion,
  opcionesValidacion,
} from "./users.schemas";

export async function listarUsuarios(solicitud: Request, respuesta: Response) {
  const paginacion = esquemaPaginacion.parse(solicitud.query, opcionesValidacion);
  const resultado = await servicioUsuarios.listarUsuarios(paginacion);
  respuesta.status(200).json(resultado);
}

export async function obtenerUsuario(solicitud: Request, respuesta: Response) {
  const { id } = esquemaIdUsuario.parse(solicitud.params, opcionesValidacion);
  const usuario = await servicioUsuarios.obtenerUsuario(id);
  respuesta.status(200).json({ datos: usuario });
}

export async function crearUsuario(solicitud: Request, respuesta: Response) {
  const datosValidados = esquemaCrearUsuario.parse(solicitud.body, opcionesValidacion);
  const usuario = await servicioUsuarios.crearUsuario(datosValidados);
  respuesta.location(`${solicitud.baseUrl}/${usuario.id}`).status(201).json({ datos: usuario });
}

export async function actualizarUsuario(solicitud: Request, respuesta: Response) {
  const { id } = esquemaIdUsuario.parse(solicitud.params, opcionesValidacion);
  const datosValidados = esquemaActualizarUsuario.parse(solicitud.body, opcionesValidacion);
  const usuario = await servicioUsuarios.actualizarUsuario(id, datosValidados);
  respuesta.status(200).json({ datos: usuario });
}

export async function desactivarUsuario(solicitud: Request, respuesta: Response) {
  const { id } = esquemaIdUsuario.parse(solicitud.params, opcionesValidacion);
  if (solicitud.user?.id === id) {
    throw new ErrorAutenticacion("AUTODESACTIVACION_NO_PERMITIDA", 409, "No podés desactivar tu propia cuenta.");
  }
  await servicioUsuarios.desactivarUsuario(id);
  respuesta.status(204).end();
}

export const manejarErroresUsuarios: ErrorRequestHandler = (
  error: unknown, solicitud, respuesta, siguiente,
) => {
  if (respuesta.headersSent) {
    siguiente(error);
    return;
  }

  if (error instanceof servicioUsuarios.ErrorUsuarios) {
    const estados = { USUARIO_NO_ENCONTRADO: 404, EMAIL_DUPLICADO: 409, ROL_INEXISTENTE: 400 };
    respuesta.status(estados[error.codigo]).json({
      error: { codigo: error.codigo, mensaje: error.message },
    });
    return;
  }

  manejarErrores(error, solicitud, respuesta, siguiente);
};
