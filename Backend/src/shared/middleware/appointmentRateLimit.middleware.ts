import { createHash } from "node:crypto";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
const message = { error: { codigo: "INTENTOS_EXCEDIDOS", mensaje: "Demasiadas solicitudes. Intentá nuevamente más tarde." } };
const comunes = { standardHeaders: "draft-8" as const, legacyHeaders: false, message };
export const limiteDisponibilidad = rateLimit({ ...comunes, windowMs: 60000, limit: 120 });
export const limiteReservasPublicas = rateLimit({ ...comunes, windowMs: 15 * 60000, limit: 60 });
export const limiteRecuperacion = rateLimit({
  ...comunes, windowMs: 15 * 60000, limit: 10,
  keyGenerator: (req) => {
    const key = req.get("Idempotency-Key");
    return key && /^[A-Za-z0-9_-]{43}$/u.test(key)
      ? "key:" + createHash("sha256").update(key).digest("hex")
      : "ip:" + ipKeyGenerator(req.ip ?? "127.0.0.1");
  },
});
export const limiteAccesoPrivado = rateLimit({ ...comunes, windowMs: 15 * 60000, limit: 120 });
