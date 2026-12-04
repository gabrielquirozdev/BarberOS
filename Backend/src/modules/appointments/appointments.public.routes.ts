import { json, Router } from "express";
import { manejarErrores } from "../../shared/middleware/errorHandler.middleware";
import {
  limiteAccesoPrivado, limiteRecuperacion, limiteReservasPublicas,
} from "../../shared/middleware/appointmentRateLimit.middleware";
import * as c from "./appointments.controller";
const rutas = Router();
rutas.use((_s, r, siguiente) => { r.set("Cache-Control", "no-store").set("Referrer-Policy", "no-referrer"); siguiente(); });
rutas.post("/", limiteReservasPublicas, limiteRecuperacion, json({ limit: "16kb" }), c.crearPublica);
rutas.get("/:id", limiteAccesoPrivado, c.privada);
rutas.post("/:id/cancel", limiteAccesoPrivado, c.cancelarPublica);
rutas.use(manejarErrores);
export default rutas;
