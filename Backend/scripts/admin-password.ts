import { stdin, stdout } from "node:process";
import { StringDecoder } from "node:string_decoder";
import type { ReadStream, WriteStream } from "node:tty";
import type { ZodError } from "zod";
import { esquemaAdministradorInicial, opcionesValidacion } from "../src/modules/auth/auth.schemas";

const esquemaContrasena = esquemaAdministradorInicial.shape.password;
type EntradaConsola = Pick<ReadStream, "on" | "removeListener" | "setRawMode" | "resume" | "pause" | "isRaw">;
type SalidaConsola = Pick<WriteStream, "write">;

export class ErrorEntradaContrasena extends Error {}

export function validarContrasena(valor: string) {
  return esquemaContrasena.parse(valor, opcionesValidacion);
}

export function formatearErrorValidacion(error: ZodError) {
  return "Datos inválidos: " + error.issues.map(
    (problema) => (problema.path.join(".") || "password") + ": " + problema.message,
  ).join("; ");
}

export function leerContrasena(
  pregunta: string,
  entrada: EntradaConsola = stdin,
  salida: SalidaConsola = stdout,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let valor = "";
    let finalizada = false;
    const decoder = new StringDecoder("utf8");
    const modoAnterior = entrada.isRaw === true;

    function terminar(error?: Error) {
      if (finalizada) return;
      finalizada = true;
      entrada.removeListener("data", recibir);
      entrada.removeListener("end", finEntrada);
      entrada.removeListener("error", errorEntrada);
      entrada.setRawMode(modoAnterior);
      entrada.pause();
      salida.write("\n");
      if (error) reject(error);
      else resolve(valor);
    }

    function finEntrada() {
      terminar(new ErrorEntradaContrasena("La entrada se cerró antes de completar la contraseña."));
    }
    function errorEntrada() {
      terminar(new ErrorEntradaContrasena("No se pudo leer la contraseña desde la terminal."));
    }
    function recibir(buffer: Buffer | string) {
      const texto = typeof buffer === "string" ? buffer : decoder.write(buffer);
      for (const caracter of texto) {
        if (caracter === "\u0003") {
          terminar(new ErrorEntradaContrasena("Operación cancelada."));
          return;
        }
        if (caracter === "\r" || caracter === "\n") { terminar(); return; }
        if (caracter === "\u007f" || caracter === "\b") {
          valor = Array.from(valor).slice(0, -1).join("");
          continue;
        }
        if (caracter < " ") {
          terminar(new ErrorEntradaContrasena("La contraseña contiene una entrada de control no permitida."));
          return;
        }
        valor += caracter;
        // Zod cuenta y limita Unicode: el lector no usa un contador UTF-16 distinto.
        const resultado = esquemaContrasena.safeParse(valor, opcionesValidacion);
        if (!resultado.success && resultado.error.issues.some((problema) => problema.code === "too_big")) {
          terminar(resultado.error);
          return;
        }
      }
    }

    salida.write(pregunta);
    entrada.on("data", recibir);
    entrada.on("end", finEntrada);
    entrada.on("error", errorEntrada);
    entrada.setRawMode(true);
    entrada.resume();
  });
}

export async function solicitarContrasenaAdministrador({
  leer = leerContrasena,
  escribir = (mensaje: string) => { stdout.write(mensaje); },
}: {
  leer?: (pregunta: string) => Promise<string>;
  escribir?: (mensaje: string) => void;
} = {}) {
  escribir("Requisitos: entre 12 y 128 caracteres Unicode; no puede contener únicamente espacios.\n");
  const password = validarContrasena(await leer("Contraseña (entrada oculta): "));
  const confirmacion = await leer("Repetir contraseña (entrada oculta): ");
  if (password !== confirmacion) {
    throw new ErrorEntradaContrasena("Las contraseñas no coinciden.");
  }
  return password;
}
