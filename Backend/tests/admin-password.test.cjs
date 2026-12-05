const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { ZodError } = require("zod");
const {
  ErrorEntradaContrasena,
  validarContrasena,
  formatearErrorValidacion,
  leerContrasena,
  solicitarContrasenaAdministrador,
} = require("../scripts/admin-password.ts");

class EntradaPrueba extends EventEmitter {
  isRaw = false;
  pausada = true;
  setRawMode(modo) { this.isRaw = modo; return this; }
  pause() { this.pausada = true; return this; }
  resume() { this.pausada = false; return this; }
}
function consola() {
  const entrada = new EntradaPrueba();
  let texto = "";
  const salida = { write(fragmento) { texto += fragmento; return true; } };
  return { entrada, salida, texto: () => texto };
}
function comprobarLimpieza(c) {
  assert.equal(c.entrada.isRaw, false);
  assert.equal(c.entrada.pausada, true);
  for (const evento of ["data", "end", "error"]) assert.equal(c.entrada.listenerCount(evento), 0);
}
async function capturar(c, fragmentos) {
  const pendiente = leerContrasena("Entrada oculta: ", c.entrada, c.salida);
  for (const fragmento of fragmentos) c.entrada.emit("data", fragmento);
  return pendiente;
}
const simbolo = String.fromCodePoint(0x1f512);

for (const [nombre,valor,aceptada] of [
  ["11 caracteres", "a".repeat(11), false],
  ["12 caracteres", "a".repeat(12), true],
  ["128 caracteres", "a".repeat(128), true],
  ["129 caracteres", "a".repeat(129), false],
  ["entrada vacía", "", false],
  ["solo espacios", " ".repeat(12), false],
  ["65 símbolos Unicode", simbolo.repeat(65), true],
  ["128 símbolos Unicode", simbolo.repeat(128), true],
  ["129 símbolos Unicode", simbolo.repeat(129), false],
]) {
  test("Validación: " + nombre, () => {
    if (aceptada) assert.ok(validarContrasena(valor) === valor);
    else assert.throws(() => validarContrasena(valor), ZodError);
  });
}

test("Se conservan los espacios y no se transforma la contraseña", () => {
  const valor = " " + "a".repeat(12) + " ";
  assert.ok(validarContrasena(valor) === valor);
});

test("Los requisitos aparecen antes de la captura y luego se confirma", async () => {
  const eventos = [];
  const valor = "a".repeat(12);
  const resultado = await solicitarContrasenaAdministrador({
    escribir: (mensaje) => eventos.push(mensaje),
    leer: async (pregunta) => { eventos.push(pregunta); return valor; },
  });
  assert.match(eventos[0], /12.*128.*espacios/);
  assert.match(eventos[1], /^Contraseña/);
  assert.match(eventos[2], /^Repetir/);
  assert.ok(resultado === valor);
  assert.ok(eventos.every((e) => !e.includes(valor)));
});

test("Una primera contraseña inválida no solicita confirmación", async () => {
  let lecturas = 0;
  await assert.rejects(solicitarContrasenaAdministrador({
    escribir: () => {},
    leer: async () => { lecturas++; return "a".repeat(11); },
  }), ZodError);
  assert.equal(lecturas, 1);
});

test("La confirmación exige igualdad exacta", async () => {
  const valores = ["a".repeat(12), "b".repeat(12)];
  await assert.rejects(solicitarContrasenaAdministrador({
    escribir: () => {}, leer: async () => valores.shift(),
  }), (error) => error instanceof ErrorEntradaContrasena && /no coinciden/.test(error.message));
});

for (const [nombre,valor,patron] of [
  ["mínimo", "a".repeat(11), /12/],
  ["máximo", "a".repeat(129), /128/],
  ["espacios", " ".repeat(12), /únicamente espacios/],
]) {
  test("Mensaje específico y sin valor recibido: " + nombre, () => {
    let error;
    try { validarContrasena(valor); } catch (e) { error = e; }
    assert.ok(error instanceof ZodError);
    const mensaje = formatearErrorValidacion(error);
    assert.match(mensaje, /Datos inválidos: password:/);
    assert.match(mensaje, patron);
    assert.ok(!mensaje.includes(valor));
  });
}

for (const fin of ["\r", "\n", "\r\n"]) {
  test("Captura oculta con terminador " + JSON.stringify(fin), async () => {
    const c = consola(), valor = "a".repeat(12);
    assert.ok(await capturar(c, [Buffer.from(valor + fin)]) === valor);
    assert.ok(!c.texto().includes(valor));
    comprobarLimpieza(c);
  });
}

test("El lector permite 128 símbolos Unicode, igual que Zod", async () => {
  const c = consola(), valor = simbolo.repeat(128);
  const resultado = await capturar(c, [Buffer.from(valor + "\r")]);
  assert.ok(validarContrasena(resultado) === valor);
  assert.ok(!c.texto().includes(simbolo));
  comprobarLimpieza(c);
});

test("El lector rechaza 129 símbolos con el error máximo de Zod", async () => {
  const c = consola();
  await assert.rejects(capturar(c, [Buffer.from(simbolo.repeat(129) + "\r")]),
    (error) => error instanceof ZodError && /128/.test(formatearErrorValidacion(error)));
  assert.ok(!c.texto().includes(simbolo));
  comprobarLimpieza(c);
});

test("El lector rechaza 129 caracteres ASCII con el error de Zod", async () => {
  const c = consola();
  await assert.rejects(capturar(c, [Buffer.from("a".repeat(129) + "\r")]), ZodError);
  comprobarLimpieza(c);
});

test("UTF-8 fragmentado en bytes conserva Unicode", async () => {
  const c = consola(), valor = simbolo.repeat(12);
  const fragmentos = [...Buffer.from(valor + "\r")].map((byte) => Buffer.from([byte]));
  assert.ok(await capturar(c, fragmentos) === valor);
  comprobarLimpieza(c);
});

test("También se aceptan eventos de texto", async () => {
  const c = consola(), valor = "a".repeat(12);
  assert.ok(await capturar(c, [valor, "\r"]) === valor);
  comprobarLimpieza(c);
});

test("Retroceso elimina un punto Unicode completo", async () => {
  const c = consola(), valor = "a".repeat(12);
  assert.ok(await capturar(c, [Buffer.from(valor + simbolo + "\b\r")]) === valor);
  comprobarLimpieza(c);
});

test("Dos lecturas consecutivas no comparten contenido ni listeners", async () => {
  const c = consola(), valor = "a".repeat(12);
  const primera = await capturar(c, [Buffer.from(valor + "\r\n")]);
  comprobarLimpieza(c);
  const segunda = await capturar(c, [Buffer.from(valor + "\r\n")]);
  assert.ok(primera === segunda);
  comprobarLimpieza(c);
});

test("Ctrl+C cancela y restaura el modo de consola", async () => {
  const c = consola();
  await assert.rejects(capturar(c, [Buffer.from("\u0003")]), ErrorEntradaContrasena);
  comprobarLimpieza(c);
});

test("El cierre de entrada rechaza y limpia la captura", async () => {
  const c = consola(), pendiente = leerContrasena("Entrada: ", c.entrada, c.salida);
  c.entrada.emit("end");
  await assert.rejects(pendiente, ErrorEntradaContrasena);
  comprobarLimpieza(c);
});

test("Un error de entrada no expone el error recibido", async () => {
  const c = consola(), pendiente = leerContrasena("Entrada: ", c.entrada, c.salida);
  const mensajeInterno = "a".repeat(16);
  c.entrada.emit("error", new Error(mensajeInterno));
  await assert.rejects(pendiente,
    (error) => error instanceof ErrorEntradaContrasena && !error.message.includes(mensajeInterno));
  assert.ok(!c.texto().includes(mensajeInterno));
  comprobarLimpieza(c);
});
