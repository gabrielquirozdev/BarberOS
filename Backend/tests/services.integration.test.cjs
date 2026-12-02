const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { Client } = require("pg");
require("dotenv").config({ quiet: true });
const { crearCuentaPrueba, iniciarSesionPrueba, desactivarCuentaPrueba } = require("./helpers/auth-fixtures.cjs");

// Ejecutar desde Backend con el servidor local iniciado:
// $env:BARBEROS_INTEGRATION="1"; node --test tests/services.integration.test.cjs
// Crea registros de prueba y los conserva desactivados; no borra filas.
test("CRUD de servicios y regresión de usuarios contra la base local",
  { skip: process.env.BARBEROS_INTEGRATION !== "1", timeout: 60_000 },
  async () => {
    const url = new URL(process.env.DATABASE_URL);
    assert.equal(url.pathname, "/barberos");
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
    assert.equal(process.env.NODE_ENV || "development", "development");
    const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
    const base = "http://127.0.0.1:3000";
    const password = crypto.randomBytes(24).toString("base64url");
    let requests = 0;
    let administrador;
    let tokenAdmin;

    function sinCredenciales(value) {
      if (value && typeof value === "object") {
        for (const [key, nested] of Object.entries(value)) {
          assert.ok(!/password|hash/i.test(key), "La respuesta no debe incluir credenciales");
          sinCredenciales(nested);
        }
      }
    }

    async function http(label, method, path, body, expected, raw = false, contentType = "application/json", authenticated = true) {
      const response = await fetch(base + path, {
        method,
        headers: { ...(body === undefined ? {} : { "Content-Type": contentType }), ...(tokenAdmin && authenticated ? { Authorization: "Bearer " + tokenAdmin } : {}) },
        body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      const text = await response.text();
      assert.ok(!text.includes(password), "La respuesta no debe exponer la contraseña");
      const data = text ? JSON.parse(text) : null;
      sinCredenciales(data);
      requests++;
      console.log(label + ": HTTP " + response.status);
      assert.equal(response.status, expected, label);
      return { data, response, text };
    }

    try {
      await db.connect();
      administrador = await crearCuentaPrueba(db, "ADMIN");
      tokenAdmin = await iniciarSesionPrueba(administrador);
      const beforeServices = (await db.query("SELECT * FROM services ORDER BY id")).rows;
      const beforeUsers = (await db.query("SELECT * FROM users ORDER BY id")).rows;
      const beforeRoles = (await db.query("SELECT * FROM roles ORDER BY id")).rows;
      const role = beforeRoles.find((r) => r.name === "CLIENT");
      assert.ok(role, "Debe existir el rol CLIENT");

      const health = await http("Health", "GET", "/api/health", undefined, 200);
      assert.deepEqual(health.data, { status: "OK", db: "connected" });
      const initialList = await http("Catálogo inicial", "GET", "/api/services", undefined, 200);
      const activeBefore = beforeServices.filter((s) => s.active).length;
      assert.equal(initialList.data.paginacion.total, activeBefore);

      const name = "Prueba servicios " + crypto.randomUUID();
      const valid = { name, description: "Servicio de integración", price: "0.10", durationMin: 30 };
      const invalidCreates = [
        ["nombre ausente", { ...valid, name: undefined }],
        ["nombre vacío", { ...valid, name: "   " }],
        ["nombre demasiado largo", { ...valid, name: "x".repeat(101) }],
        ["nombre con NUL", { ...valid, name: "a\u0000b" }],
        ["descripción demasiado larga", { ...valid, description: "x".repeat(501) }],
        ["descripción con NUL", { ...valid, description: "a\u0000b" }],
        ["precio ausente", { ...valid, price: undefined }],
        ["precio negativo", { ...valid, price: "-0.01" }],
        ["precio numérico JSON", { ...valid, price: 0.1 }],
        ["precio con tres decimales", { ...valid, price: "0.001" }],
        ["precio fuera de Decimal(10,2)", { ...valid, price: "100000000.00" }],
        ["precio con exponente", { ...valid, price: "1e2" }],
        ["precio con coma", { ...valid, price: "1,25" }],
        ["precio vacío", { ...valid, price: "" }],
        ["precio null", { ...valid, price: null }],
        ["duración cero", { ...valid, durationMin: 0 }],
        ["duración negativa", { ...valid, durationMin: -1 }],
        ["duración fraccionaria", { ...valid, durationMin: 1.5 }],
        ["duración como texto", { ...valid, durationMin: "30" }],
        ["duración fuera de INTEGER", { ...valid, durationMin: 2_147_483_648 }],
        ["campo desconocido", { ...valid, active: false }],
      ];
      for (const [label, body] of invalidCreates) {
        await http(label, "POST", "/api/services", body, 400);
      }
      await http("JSON inválido de servicios", "POST", "/api/services", "{", 400, true);
      await http("Cuerpo mayor a 16kb", "POST", "/api/services", { name: "x".repeat(17_000) }, 413);
      await http("Charset no soportado", "POST", "/api/services", "{}", 415, true, "application/json; charset=invalid");
      for (const method of ["GET", "PATCH", "DELETE"]) {
        await http("UUID inválido " + method, method, "/api/services/no-es-uuid",
          method === "PATCH" ? { price: "1" } : undefined, 400);
        await http("Servicio inexistente " + method, method, "/api/services/" + crypto.randomUUID(),
          method === "PATCH" ? { price: "1" } : undefined, 404);
      }
      for (const query of ["?limite=101", "?pagina=0", "?limite=1.5", "?active=false"]) {
        await http("Paginación inválida " + query, "GET", "/api/services" + query, undefined, 400);
      }

      const created = await http("Crear servicio decimal", "POST", "/api/services",
        { ...valid, name: "  " + name + "  " }, 201);
      const id = created.data.datos.id;
      await http("Servicio activo público por ID", "GET", "/api/services/" + id, undefined, 200, false, "application/json", false);
      const catalogoPublico = await http("Catálogo activo sin token", "GET", "/api/services?limite=100", undefined, 200, false, "application/json", false);
      assert.ok(catalogoPublico.data.datos.some((s) => s.id === id));
      assert.equal(created.data.datos.name, name);
      assert.equal(created.data.datos.price, "0.10");
      assert.equal(created.data.datos.active, true);
      assert.equal(created.response.headers.get("location"), "/api/services/" + id);
      const free = await http("Crear servicio gratuito", "POST", "/api/services",
        { name: name + " gratuito", price: "0", durationMin: 1 }, 201);
      assert.equal(free.data.datos.price, "0.00");
      assert.equal(free.data.datos.description, null);
      const maximum = await http("Crear precio máximo", "POST", "/api/services",
        { name: name + " máximo", price: "99999999.99", durationMin: 2_147_483_647 }, 201);
      assert.equal(maximum.data.datos.price, "99999999.99");
      await http("Nombre duplicado", "POST", "/api/services", valid, 409);
      const read = await http("Consultar servicio", "GET", "/api/services/" + id, undefined, 200);
      assert.equal(read.data.datos.price, "0.10");

      const listed = await http("Listar servicios", "GET", "/api/services?limite=100", undefined, 200);
      assert.equal(listed.data.paginacion.total, activeBefore + 3);
      assert.ok(listed.data.datos.some((s) => s.id === id));
      const page = await http("Paginación válida", "GET", "/api/services?pagina=1&limite=1", undefined, 200);
      assert.equal(page.data.datos.length, 1);
      assert.equal(page.data.paginacion.totalPaginas, activeBefore + 3);

      await http("PATCH vacío", "PATCH", "/api/services/" + id, {}, 400);
      await http("PATCH precio inválido", "PATCH", "/api/services/" + id, { price: "0.001" }, 400);
      await http("PATCH duración inválida", "PATCH", "/api/services/" + id, { durationMin: 0 }, 400);
      await http("PATCH nombre inválido", "PATCH", "/api/services/" + id, { name: "" }, 400);
      await http("PATCH campo no permitido", "PATCH", "/api/services/" + id, { active: false }, 400);
      await http("PATCH nombre duplicado", "PATCH", "/api/services/" + id, { name: free.data.datos.name }, 409);
      const updated = await http("Actualizar servicio", "PATCH", "/api/services/" + id,
        { name: name + " actualizado", description: null, price: "12345678.90", durationMin: 45 }, 200);
      assert.equal(updated.data.datos.price, "12345678.90");
      const persisted = (await db.query("SELECT name,description,price::text AS price,duration_min,active FROM services WHERE id=$1", [id])).rows[0];
      assert.equal(persisted.name, name + " actualizado");
      assert.equal(persisted.price, "12345678.90");
      assert.equal(persisted.description, null);
      assert.equal(persisted.duration_min, 45);
      assert.equal(persisted.active, true);
      const readUpdated = await http("Consultar cambios", "GET", "/api/services/" + id, undefined, 200);
      assert.equal(readUpdated.data.datos.price, persisted.price);

      const serviceIds = [id, free.data.datos.id, maximum.data.datos.id];
      for (const serviceId of serviceIds) {
        const deleted = await http("Baja lógica", "DELETE", "/api/services/" + serviceId, undefined, 204);
        assert.equal(deleted.text, "");
      }
      await http("Consultar servicio desactivado", "GET", "/api/services/" + id, undefined, 404);
      await http("Actualizar servicio desactivado", "PATCH", "/api/services/" + id, { price: "1" }, 404);
      await http("Repetir baja", "DELETE", "/api/services/" + id, undefined, 404);
      const finalList = await http("Catálogo tras bajas", "GET", "/api/services?limite=100", undefined, 200);
      assert.equal(finalList.data.paginacion.total, activeBefore);
      assert.ok(finalList.data.datos.every((s) => !serviceIds.includes(s.id)));
      const afterServices = (await db.query("SELECT * FROM services ORDER BY id")).rows;
      assert.equal(afterServices.length, beforeServices.length + 3);
      assert.ok(afterServices.filter((s) => serviceIds.includes(s.id)).every((s) => s.active === false));
      assert.ok(JSON.stringify(afterServices.filter((s) => !serviceIds.includes(s.id))) === JSON.stringify(beforeServices),
        "Los servicios preexistentes deben permanecer intactos");

      const email = "regresion-services-" + crypto.randomUUID() + "@example.com";
      const userData = { name: "Prueba", surname: "Servicios", email, password, roleId: role.id };
      await http("Usuarios: UUID inválido", "GET", "/api/users/invalido", undefined, 400);
      await http("Usuarios: JSON inválido", "POST", "/api/users", "{", 400, true);
      await http("Usuarios: body inválido", "POST", "/api/users", {}, 400);
      await http("Usuarios: cuerpo grande", "POST", "/api/users", { name: "x".repeat(17_000) }, 413);
      await http("Usuarios: charset inválido", "POST", "/api/users", "{}", 415, true, "application/json; charset=invalid");
      const userCreated = await http("Usuarios: crear", "POST", "/api/users", userData, 201);
      const userId = userCreated.data.datos.id;
      assert.equal(userCreated.data.datos.roleId, role.id);
      await http("Usuarios: email duplicado", "POST", "/api/users", userData, 409);
      const usersList = await http("Usuarios: listar", "GET", "/api/users?limite=100", undefined, 200);
      assert.ok(usersList.data.datos.some((u) => u.id === userId));
      await http("Usuarios: consultar", "GET", "/api/users/" + userId, undefined, 200);
      const userUpdated = await http("Usuarios: actualizar", "PATCH", "/api/users/" + userId, { name: "Prueba actualizada" }, 200);
      assert.equal(userUpdated.data.datos.name, "Prueba actualizada");
      await http("Usuarios: PATCH vacío", "PATCH", "/api/users/" + userId, {}, 400);
      await http("Usuarios: baja lógica", "DELETE", "/api/users/" + userId, undefined, 204);
      await http("Usuarios: consultar desactivado", "GET", "/api/users/" + userId, undefined, 404);
      const afterUsers = (await db.query("SELECT * FROM users ORDER BY id")).rows;
      assert.equal(afterUsers.length, beforeUsers.length + 1);
      assert.equal(afterUsers.find((u) => u.id === userId).enabled, false);
      assert.ok(JSON.stringify(afterUsers.filter((u) => u.id !== userId)) === JSON.stringify(beforeUsers),
        "Los usuarios preexistentes deben permanecer intactos");
      assert.ok(JSON.stringify((await db.query("SELECT * FROM roles ORDER BY id")).rows) === JSON.stringify(beforeRoles),
        "Los roles deben permanecer intactos");
      console.log("Peticiones HTTP verificadas: " + requests);
      console.log("Persistencia decimal exacta, bajas lógicas y datos preexistentes: OK");
      console.log("Datos nuevos conservados: 3 servicios y 1 usuario, todos desactivados");
    } finally {
      try { if (administrador) await desactivarCuentaPrueba(db, administrador); } finally { await db.end(); }
    }
  });
