import type { Request, RequestHandler, Response } from "express";
import { esquemaLogin, opcionesValidacion } from "./auth.schemas";
import * as servicioAutenticacion from "./auth.service";
import { sesionInvalida } from "./auth.errors";

export const validarCredenciales: RequestHandler = (solicitud, respuesta, siguiente) => {
  respuesta.locals.credenciales = esquemaLogin.parse(solicitud.body, opcionesValidacion);
  siguiente();
};

export async function login(_solicitud: Request, respuesta: Response) {
  const datos = esquemaLogin.parse(respuesta.locals.credenciales, opcionesValidacion);
  const resultado = await servicioAutenticacion.iniciarSesion(datos);
  respuesta.set("Cache-Control", "no-store").status(200).json({ datos: resultado });
}

export function consultarIdentidad(solicitud: Request, respuesta: Response) {
  if (!solicitud.user) throw sesionInvalida();
  respuesta.set("Cache-Control", "no-store").status(200).json({ datos: solicitud.user });
}
