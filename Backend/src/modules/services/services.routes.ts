import { json, Router } from "express";
import {
  actualizarServicio,
  crearServicio,
  desactivarServicio,
  listarServicios,
  manejarErroresServicios,
  obtenerServicio,
} from "./services.controller";

const rutasServicios = Router();

rutasServicios.use(json({ limit: "16kb" }));
rutasServicios.get("/", listarServicios);
rutasServicios.get("/:id", obtenerServicio);
rutasServicios.post("/", crearServicio);
rutasServicios.patch("/:id", actualizarServicio);
rutasServicios.delete("/:id", desactivarServicio);
rutasServicios.use(manejarErroresServicios);

export default rutasServicios;
