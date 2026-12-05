import { z } from "zod";
import { esquemaCrearUsuario } from "../users/users.schemas";

export const esquemaLogin = z.strictObject({
  email: z.string().trim().toLowerCase().max(255).pipe(z.email()),
  // No normalizar ni recortar contraseñas.
  password: z.string().min(1).max(128),
});
export const esquemaAdministradorInicial = esquemaCrearUsuario.omit({ roleId: true });
export const esquemaRol = z.enum(["ADMIN", "BARBER", "CLIENT"]);
export const opcionesValidacion = { error: z.locales.es().localeError };
export type DatosLogin = z.infer<typeof esquemaLogin>;
export type DatosAdministradorInicial = z.infer<typeof esquemaAdministradorInicial>;
export type Rol = z.infer<typeof esquemaRol>;
