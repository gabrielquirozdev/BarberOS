const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { Client } = require("pg");
const jwt = require("jsonwebtoken");
require("dotenv").config({ quiet: true });
const { crearCuentaPrueba, desactivarCuentaPrueba } = require("./helpers/auth-fixtures.cjs");

test("JWT, permisos, límites e inicialización administrativa",
  { skip: process.env.BARBEROS_INTEGRATION !== "1", timeout: 90_000 },
  async () => {
    const url = new URL(process.env.DATABASE_URL);
    assert.equal(url.pathname, "/barberos");
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
    const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
    const base = "http://127.0.0.1:3000";
    const clave = Buffer.from(process.env.JWT_SECRET, "base64");
    const issuer = process.env.JWT_ISSUER || "barberos-api";
    const audience = process.env.JWT_AUDIENCE || "barberos-admin";
    const cuentas = [];
    const secretos = [process.env.JWT_SECRET, process.env.DATABASE_URL];
    let consultas = 0;
    let servidorLimite;
    let prisma;
    function limpio(data) {
      if (data && typeof data === "object") for (const [key, value] of Object.entries(data)) {
        assert.ok(!/password|hash/i.test(key), "No debe exponerse un campo de credenciales");
        limpio(value);
      }
    }
    async function http(label, method, path, body, expected, token) {
      const r = await fetch(base + path, {
        method,
        headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(token ? { Authorization: "Bearer " + token } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
      const text = await r.text();
      for (const secreto of secretos.filter(Boolean)) assert.ok(!text.includes(secreto), "No deben exponerse secretos");
      const data = text ? (r.headers.get("content-type")?.includes("application/json") ? JSON.parse(text) : text) : null;
      limpio(data);
      consultas++;
      console.log(label + ": HTTP " + r.status);
      assert.equal(r.status, expected, label);
      return { data, r };
    }
    const firmar = (id, opciones = {}) => jwt.sign({}, clave, {
      algorithm: "HS256", subject: id, issuer, audience, expiresIn: 900, ...opciones,
    });
    const password = () => crypto.randomBytes(24).toString("base64url");
    const datosAdmin = () => {
      const p = password(); secretos.push(p);
      return { name: "Prueba inicial JWT", surname: "Integracion",
        email: "bootstrap-test-" + crypto.randomUUID() + "@example.com", password: p };
    };
    try {
      await db.connect();
      const beforeUsers = (await db.query("SELECT * FROM users ORDER BY id")).rows;
      const beforeServices = (await db.query("SELECT * FROM services ORDER BY id")).rows;
      const beforeRoles = (await db.query("SELECT * FROM roles ORDER BY id")).rows;
      ({ prisma } = require("../dist/shared/db/connection"));
      const { crearAdministradorInicial, ErrorAdministradorInicial } =
        require("../dist/modules/auth/admin-bootstrap.service");

      const client = await crearCuentaPrueba(db, "CLIENT"); cuentas.push(client); secretos.push(client.password);
      let admin;
      const activos = (await db.query(
        "SELECT count(*)::int AS n FROM users u JOIN roles r ON r.id=u.role_id WHERE u.enabled AND r.name=$1", ["ADMIN"],
      )).rows[0].n;
      if (activos === 0) {
        const duplicado = datosAdmin(); duplicado.email = client.email;
        await assert.rejects(crearAdministradorInicial(duplicado), ErrorAdministradorInicial);
        const a = datosAdmin(), b = datosAdmin();
        const resultados = await Promise.allSettled([crearAdministradorInicial(a), crearAdministradorInicial(b)]);
        assert.equal(resultados.filter((r) => r.status === "fulfilled").length, 1,
          "El bloqueo debe permitir un solo administrador inicial");
        for (let i = 0; i < resultados.length; i++) {
          if (resultados[i].status === "fulfilled") {
            const datos = i === 0 ? a : b;
            admin = { ...datos, id: resultados[i].value.id };
            cuentas.push(admin);
          } else assert.ok(resultados[i].reason instanceof ErrorAdministradorInicial);
        }
        console.log("Bootstrap concurrente: una cuenta de prueba creada; segunda rechazada");
      } else {
        admin = await crearCuentaPrueba(db, "ADMIN"); cuentas.push(admin); secretos.push(admin.password);
        console.log("Bootstrap concurrente omitido: ya existe un administrador activo");
      }
      await assert.rejects(crearAdministradorInicial(datosAdmin()), ErrorAdministradorInicial);
      const barber = await crearCuentaPrueba(db, "BARBER"); cuentas.push(barber); secretos.push(barber.password);
      const disabled = await crearCuentaPrueba(db, "BARBER"); cuentas.push(disabled); secretos.push(disabled.password);
      await desactivarCuentaPrueba(db, disabled);

      const terminal = spawnSync(process.execPath, ["--import", "tsx", "scripts/create-admin.ts"],
        { encoding: "utf8", timeout: 15000, stdio: ["pipe", "pipe", "pipe"] });
      assert.equal(terminal.status, 1);
      assert.ok((terminal.stderr || "").includes("terminal interactiva"),
        "El comando debe rechazar ejecución sin entrada segura");
      console.log("Comando inicial sin TTY: rechazado sin crear una cuenta");

      const salud = await http("Health", "GET", "/api/health", undefined, 200);
      assert.deepEqual(salud.data, { status: "OK", db: "connected" });
      const publico = await http("Catálogo público", "GET", "/api/services", undefined, 200);
      if (publico.data.datos.length) {
        await http("Servicio público por ID", "GET", "/api/services/" + publico.data.datos[0].id, undefined, 200);
      } else await http("Servicio inexistente público", "GET", "/api/services/" + crypto.randomUUID(), undefined, 404);

      for (const body of [{}, { email: "invalido", password: "x" },
        { email: admin.email, password: "" }, { email: admin.email, password: admin.password, role: "ADMIN" }]) {
        await http("Login formato inválido", "POST", "/api/auth/login", body, 400);
      }
      const wrong = await http("Contraseña incorrecta", "POST", "/api/auth/login",
        { email: admin.email, password: "incorrecta-no-se-muestra" }, 401);
      const unknown = await http("Cuenta inexistente", "POST", "/api/auth/login",
        { email: "no-existe-" + crypto.randomUUID() + "@example.com", password: "no-se-muestra" }, 401);
      const inactive = await http("Cuenta desactivada", "POST", "/api/auth/login",
        { email: disabled.email, password: disabled.password }, 401);
      const rejectedClient = await http("CLIENT sin acceso al login", "POST", "/api/auth/login",
        { email: client.email, password: client.password }, 401);
      assert.deepEqual(wrong.data, unknown.data);
      assert.deepEqual(wrong.data, inactive.data);
      assert.deepEqual(wrong.data, rejectedClient.data);

      const login = await http("Login ADMIN", "POST", "/api/auth/login",
        { email: admin.email.toUpperCase(), password: admin.password }, 200);
      const tokenAdmin = login.data.datos.accessToken; secretos.push(tokenAdmin);
      assert.equal(login.data.datos.expiresIn, 900);
      assert.equal(login.r.headers.get("cache-control"), "no-store");
      const claims = jwt.verify(tokenAdmin, clave, { algorithms: ["HS256"], issuer, audience });
      assert.equal(claims.exp - claims.iat, 900);
      assert.deepEqual(Object.keys(claims).sort(), ["aud", "exp", "iat", "iss", "sub"]);
      assert.equal(claims.sub, admin.id);
      const loginBarber = await http("Login BARBER", "POST", "/api/auth/login",
        { email: barber.email, password: barber.password }, 200);
      const tokenBarber = loginBarber.data.datos.accessToken; secretos.push(tokenBarber);
      const me = await http("Me ADMIN", "GET", "/api/auth/me", undefined, 200, tokenAdmin);
      assert.equal(me.data.datos.id, admin.id);
      assert.equal(me.data.datos.role.name, "ADMIN");
      assert.equal(me.r.headers.get("cache-control"), "no-store");
      await http("Me BARBER", "GET", "/api/auth/me", undefined, 200, tokenBarber);
      const noToken = await http("Me sin token", "GET", "/api/auth/me", undefined, 401);
      assert.equal(noToken.r.headers.get("www-authenticate"), "Bearer");
      for (const token of ["invalido", "a.b.c", tokenAdmin.slice(0, -5) + "xxxxx",
        firmar(admin.id, { expiresIn: -1 }), firmar(admin.id, { issuer: "otro" }),
        firmar(admin.id, { audience: "otro" }), firmar(admin.id, { algorithm: "HS384" }),
        firmar(admin.id, { expiresIn: 3600 }), firmar("no-es-uuid"),
        jwt.sign({}, clave, { subject: admin.id, issuer, audience }),
        jwt.sign({}, "", { algorithm: "none", subject: admin.id, issuer, audience, expiresIn: 900 })]) {
        await http("JWT inválido/alterado/vencido", "GET", "/api/auth/me", undefined, 401, token);
      }
      await http("Token en query rechazado", "GET", "/api/auth/me?token=omitido", undefined, 401);
      await http("Registro público inexistente", "POST", "/api/auth/register", {}, 404);
      const clientToken = firmar(client.id);
      await http("CLIENT autenticado sin permiso", "GET", "/api/auth/me", undefined, 403, clientToken);
      await http("Usuarios sin token", "GET", "/api/users", undefined, 401);
      await http("Usuarios ADMIN", "GET", "/api/users", undefined, 200, tokenAdmin);
      for (const [method, path, body] of [
        ["GET", "/api/users", undefined], ["GET", "/api/users/" + client.id, undefined],
        ["POST", "/api/users", { roleId: beforeRoles.find((r) => r.name === "ADMIN").id }],
        ["PATCH", "/api/users/" + client.id, { name: "No permitido" }],
        ["DELETE", "/api/users/" + client.id, undefined],
        ["POST", "/api/services", {}],
        ["PATCH", "/api/services/" + crypto.randomUUID(), {}],
        ["DELETE", "/api/services/" + crypto.randomUUID(), undefined],
      ]) {
        await http("Administración sin token " + method, method, path, body, 401);
        await http("BARBER sin permiso " + method, method, path, body, 403, tokenBarber);
      }
      await http("Autodesactivación ADMIN rechazada", "DELETE", "/api/users/" + admin.id, undefined, 409, tokenAdmin);
      const roleClient = beforeRoles.find((r) => r.name === "CLIENT");
      const roleBarber = beforeRoles.find((r) => r.name === "BARBER");
      await db.query("UPDATE users SET role_id=$1 WHERE id=$2", [roleClient.id, barber.id]);
      await http("Rol actual leído desde BD", "GET", "/api/auth/me", undefined, 403, tokenBarber);
      await db.query("UPDATE users SET role_id=$1 WHERE id=$2", [roleBarber.id, barber.id]);
      await http("Permiso restaurado desde BD", "GET", "/api/auth/me", undefined, 200, tokenBarber);
      await http("ADMIN desactiva cuenta de prueba", "DELETE", "/api/users/" + barber.id, undefined, 204, tokenAdmin);
      await http("Token rechazado tras baja", "GET", "/api/auth/me", undefined, 401, tokenBarber);
      await http("Login rechazado tras baja", "POST", "/api/auth/login",
        { email: barber.email, password: barber.password }, 401);

      const rateEmail = "limite-" + crypto.randomUUID() + "@example.com";
      for (let i = 0; i < 10; i++) await http("Límite cuenta intento " + (i + 1),
        "POST", "/api/auth/login", { email: rateEmail, password: "incorrecta" }, 401);
      const limited = await http("Límite cuenta excedido", "POST", "/api/auth/login",
        { email: rateEmail.toUpperCase(), password: "incorrecta" }, 429);
      assert.ok(limited.r.headers.get("retry-after"));

      const express = require("express");
      const { limiteLoginIp } = require("../dist/shared/middleware/loginRateLimit.middleware");
      const isolated = express();
      isolated.post("/", limiteLoginIp, (_req, res) => res.status(401).json({ error: "prueba" }));
      servidorLimite = await new Promise((resolve) => {
        const server = isolated.listen(0, "127.0.0.1", () => resolve(server));
      });
      const rateUrl = "http://127.0.0.1:" + servidorLimite.address().port;
      for (let i = 0; i < 101; i++) {
        const r = await fetch(rateUrl, { method: "POST", signal: AbortSignal.timeout(5000) });
        await r.text();
        assert.equal(r.status, i < 100 ? 401 : 429);
      }
      console.log("Límite IP: 100 intentos admitidos; intento 101 devuelve 429");
      const ownIds = cuentas.map((u) => u.id);
      const remaining = (await db.query("SELECT * FROM users WHERE NOT (id=ANY($1::uuid[])) ORDER BY id", [ownIds])).rows;
      assert.ok(JSON.stringify(remaining) === JSON.stringify(beforeUsers), "Usuarios preexistentes intactos");
      assert.ok(JSON.stringify((await db.query("SELECT * FROM services ORDER BY id")).rows) === JSON.stringify(beforeServices),
        "Servicios preexistentes intactos");
      assert.ok(JSON.stringify((await db.query("SELECT * FROM roles ORDER BY id")).rows) === JSON.stringify(beforeRoles),
        "Roles intactos");
      console.log("Peticiones JWT verificadas: " + consultas + "; adicionales límite IP: 101");
    } finally {
      if (servidorLimite) await new Promise((resolve) => servidorLimite.close(resolve));
      try {
        for (const cuenta of cuentas) await desactivarCuentaPrueba(db, cuenta);
        console.log("Cuentas ficticias desactivadas; ninguna cuenta real creada");
      } finally {
        await db.end();
        if (prisma) await prisma.$disconnect();
      }
    }
  });
