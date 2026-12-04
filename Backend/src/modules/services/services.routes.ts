//Define los endpoints de /api/services y los conecta con su controller.
import expres, { Router } from "express";
import * as controller from "./services.controller";

const router = Router();

//TEMPORAL: quitar cuando app.ts habilite express.json() globalmente
router.use(expres.json());

//TODO: proteger POST/PATCH/DELETE con authMiddleware 
// (a coordinar con quien hace autenticación)
router.get("/", controller.list);
router.get("/:id", controller.getById);
router.post("/", controller.create);
router.patch("/:id", controller.update);
router.delete("/:id", controller.remove); 

export default router; 