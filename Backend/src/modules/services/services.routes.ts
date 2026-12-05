import { json, Router } from "express";
import { autenticar } from "../../shared/middleware/auth.middleware";
import { requerirRol } from "../../shared/middleware/requireRole.middleware";

import {
  actualizarServicio,
  crearServicio,
  desactivarServicio,
  listarServicios,
  manejarErroresServicios,
  obtenerServicio,
} from "./services.controller";

const rutasServicios = Router();

rutasServicios.get("/", listarServicios);
rutasServicios.get("/:id", obtenerServicio);
rutasServicios.use(autenticar, requerirRol("ADMIN"), json({ limit: "16kb" }));
rutasServicios.post("/", crearServicio);
rutasServicios.patch("/:id", actualizarServicio);
rutasServicios.delete("/:id", desactivarServicio);
rutasServicios.use(manejarErroresServicios);

export default rutasServicios;
