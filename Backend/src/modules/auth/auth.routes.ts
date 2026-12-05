import { json, Router } from "express";
import { autenticar } from "../../shared/middleware/auth.middleware";
import { requerirRol } from "../../shared/middleware/requireRole.middleware";
import { limiteLoginCuenta, limiteLoginIp } from "../../shared/middleware/loginRateLimit.middleware";
import { manejarErrores } from "../../shared/middleware/errorHandler.middleware";
import { consultarIdentidad, login, validarCredenciales } from "./auth.controller";

const rutasAutenticacion = Router();
rutasAutenticacion.post("/login",
  limiteLoginIp, json({ limit: "4kb" }), validarCredenciales, limiteLoginCuenta, login,
);
rutasAutenticacion.get("/me", autenticar, requerirRol("ADMIN", "BARBER"), consultarIdentidad);
rutasAutenticacion.use(manejarErrores);
export default rutasAutenticacion;
