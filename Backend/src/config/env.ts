import "dotenv/config";
import { z } from "zod";

const secretoJwt = z.string().refine((valor) => {
  const bytes = Buffer.from(valor, "base64");
  return bytes.length >= 32 && bytes.length <= 64 && bytes.toString("base64") === valor;
}, { error: "JWT_SECRET debe contener entre 32 y 64 bytes aleatorios codificados en base64." });

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  DATABASE_URL: z.url(),
  JWT_SECRET: secretoJwt,
  JWT_ISSUER: z.string().trim().min(1).max(100).default("barberos-api"),
  JWT_AUDIENCE: z.string().trim().min(1).max(100).default("barberos-admin"),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  // No imprimir valores recibidos: podrían contener credenciales.
  console.error("Variables de entorno inválidas: " + parsed.error.issues.map(
    (problema) => problema.path.join(".") + ": " + problema.message,
  ).join("; "));
  process.exit(1);
}
export const env = parsed.data;
