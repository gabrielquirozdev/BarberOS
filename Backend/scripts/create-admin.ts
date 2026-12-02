import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { ZodError } from "zod";
import { prisma } from "../src/shared/db/connection";
import { crearAdministradorInicial, ErrorAdministradorInicial } from "../src/modules/auth/admin-bootstrap.service";
import {
  ErrorEntradaContrasena,
  formatearErrorValidacion,
  solicitarContrasenaAdministrador,
} from "./admin-password";

async function main() {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new ErrorAdministradorInicial("Se requiere una terminal interactiva para ingresar la contraseña sin mostrarla.");
  }
  const terminal = createInterface({ input: stdin, output: stdout });
  let name: string, surname: string, email: string;
  try {
    name = await terminal.question("Nombre: ");
    surname = await terminal.question("Apellido: ");
    email = await terminal.question("Email: ");
  } finally {
    terminal.close();
  }
  const password = await solicitarContrasenaAdministrador();
  await crearAdministradorInicial({ name, surname, email, password });
  console.log("Administrador inicial creado correctamente.");
}

main().catch((error: unknown) => {
  if (error instanceof ZodError) {
    console.error(formatearErrorValidacion(error));
  } else if (error instanceof ErrorAdministradorInicial || error instanceof ErrorEntradaContrasena) {
    console.error(error.message);
  } else {
    console.error("No se pudo crear el administrador. Revisá la conexión y los permisos.");
  }
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
