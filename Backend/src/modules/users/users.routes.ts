import { json, Router } from "express";
import { autenticar } from "../../shared/middleware/auth.middleware";
import { requerirRol } from "../../shared/middleware/requireRole.middleware";

import {
  actualizarUsuario,
  crearUsuario,
  desactivarUsuario,
  listarUsuarios,
  manejarErroresUsuarios,
  obtenerUsuario,
} from "./users.controller";

const rutasUsuarios = Router();

rutasUsuarios.use(autenticar, requerirRol("ADMIN"), json({ limit: "16kb" }));
rutasUsuarios.get("/", listarUsuarios);
rutasUsuarios.get("/:id", obtenerUsuario);
rutasUsuarios.post("/", crearUsuario);
rutasUsuarios.patch("/:id", actualizarUsuario);
rutasUsuarios.delete("/:id", desactivarUsuario);
rutasUsuarios.use(manejarErroresUsuarios);

export default rutasUsuarios;
