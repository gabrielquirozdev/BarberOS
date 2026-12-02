import type { IdentidadUsuario } from "../modules/auth/auth.service";

declare global {
  namespace Express {
    interface Request {
      user?: IdentidadUsuario;
    }
  }
}
export {};
