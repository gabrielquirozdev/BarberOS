import type { RequestHandler } from "express";
import { sesionInvalida } from "../../modules/auth/auth.errors";
import { obtenerIdentidad } from "../../modules/auth/auth.service";
import { verificarToken } from "../../modules/auth/auth.tokens";

export const autenticar: RequestHandler = async (solicitud, _respuesta, siguiente) => {
  const autorizacion = solicitud.headers.authorization;
  // Límite defensivo y formato estricto; no se admiten tokens en query ni body.
  if (!autorizacion || autorizacion.length > 4096) throw sesionInvalida();
  const resultado = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/iu.exec(autorizacion);
  if (!resultado?.[1]) throw sesionInvalida();
  const id = verificarToken(resultado[1]);
  solicitud.user = await obtenerIdentidad(id);
  siguiente();
};
