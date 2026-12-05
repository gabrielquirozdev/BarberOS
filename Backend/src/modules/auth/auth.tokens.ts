import jwt from "jsonwebtoken";
import { z } from "zod";
import { env } from "../../config/env";
import { sesionInvalida } from "./auth.errors";

export const DURACION_TOKEN_SEGUNDOS = 15 * 60;
const clave = Buffer.from(env.JWT_SECRET, "base64");
const contenidoToken = z.strictObject({
  sub: z.uuid(),
  iat: z.int().positive(),
  exp: z.int().positive(),
  iss: z.literal(env.JWT_ISSUER),
  aud: z.literal(env.JWT_AUDIENCE),
}).refine(
  (datos) => datos.exp > datos.iat
    && datos.exp - datos.iat <= DURACION_TOKEN_SEGUNDOS
    && datos.iat <= Math.floor(Date.now() / 1000),
);

export function generarToken(id: string) {
  return jwt.sign({}, clave, {
    algorithm: "HS256",
    subject: id,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    expiresIn: DURACION_TOKEN_SEGUNDOS,
  });
}

export function verificarToken(token: string) {
  try {
    const contenido = jwt.verify(token, clave, {
      algorithms: ["HS256"],
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      maxAge: DURACION_TOKEN_SEGUNDOS,
    });
    const resultado = contenidoToken.safeParse(contenido);
    if (!resultado.success) throw sesionInvalida();
    return resultado.data.sub;
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) throw sesionInvalida();
    throw error;
  }
}
