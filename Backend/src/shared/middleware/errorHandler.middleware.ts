import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { ErrorDominio } from "../errors/domain.error";
import { ErrorAutenticacion } from "../../modules/auth/auth.errors";

// Respuestas comunes a todos los módulos; los errores de dominio se traducen en cada módulo.
export const manejarErrores: ErrorRequestHandler = (
  error: unknown, _solicitud, respuesta, siguiente,
) => {
  if (respuesta.headersSent) {
    siguiente(error);
    return;
  }

  if (error instanceof ErrorAutenticacion) {
    if (error.estado === 401) respuesta.set("WWW-Authenticate", "Bearer");
    respuesta.set("Cache-Control", "no-store").status(error.estado).json({
      error: { codigo: error.codigo, mensaje: error.message },
    });
    return;
  }

  if (error instanceof ErrorDominio) {
    respuesta.status(error.estado).json({ error: { codigo: error.codigo, mensaje: error.message } });
    return;
  }

  if (error instanceof ZodError) {
    respuesta.status(400).json({
      error: {
        codigo: "DATOS_INVALIDOS",
        mensaje: "Los datos enviados no son válidos.",
        detalles: error.issues.map((problema) => ({
          campo: problema.path.join("."),
          mensaje: problema.message,
        })),
      },
    });
    return;
  }

  if (error instanceof Error && "type" in error) {
    if (error.type === "entity.too.large") {
      respuesta.status(413).json({
        error: { codigo: "CUERPO_DEMASIADO_GRANDE", mensaje: "El cuerpo de la petición supera el límite permitido." },
      });
      return;
    }
    if (["entity.parse.failed", "request.aborted", "request.size.invalid"].includes(String(error.type))) {
      respuesta.status(400).json({
        error: { codigo: "JSON_INVALIDO", mensaje: "El cuerpo debe contener JSON válido." },
      });
      return;
    }
    if (["encoding.unsupported", "charset.unsupported"].includes(String(error.type))) {
      respuesta.status(415).json({
        error: { codigo: "FORMATO_NO_SOPORTADO", mensaje: "La codificación del cuerpo no está soportada." },
      });
      return;
    }
  }

  respuesta.status(500).json({
    error: { codigo: "ERROR_INTERNO", mensaje: "Error interno del servidor." },
  });
};
