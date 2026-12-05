import type { RequestHandler } from "express";
import { ErrorAutenticacion, sesionInvalida } from "../../modules/auth/auth.errors";
import type { Rol } from "../../modules/auth/auth.schemas";

export function requerirRol(...roles: Rol[]): RequestHandler {
  return (solicitud, _respuesta, siguiente) => {
    if (!solicitud.user) throw sesionInvalida();
    if (!roles.includes(solicitud.user.role.name)) {
      throw new ErrorAutenticacion("SIN_PERMISOS", 403, "No tenés permisos para esta operación.");
    }
    siguiente();
  };
}
