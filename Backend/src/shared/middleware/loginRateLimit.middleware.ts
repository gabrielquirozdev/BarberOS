import { createHash } from "node:crypto";
import { rateLimit } from "express-rate-limit";

const respuestaLimite = {
  error: { codigo: "INTENTOS_EXCEDIDOS", mensaje: "Demasiados intentos. Intentá nuevamente más tarde." },
};

// Memoria local: apropiado para una instancia. Revisar el store al escalar.
export const limiteLoginIp = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: respuestaLimite,
});

export const limiteLoginCuenta = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (_solicitud, respuesta) => createHash("sha256")
    .update(String(respuesta.locals.credenciales.email)).digest("hex"),
  message: respuestaLimite,
});
