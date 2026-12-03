const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { Client } = require("pg");
require("dotenv").config({ quiet: true });
const { baseUrl, crearCuentaPrueba, iniciarSesionPrueba, desactivarCuentaPrueba } = require("./helpers/auth-fixtures.cjs");
const { fechaLocal, sumarDias, diaSemana, instanteLocal, seSuperponen } = require("../dist/shared/utils/dates");

test("Barberos, jornadas, bloqueos, concurrencia y disponibilidad",
  { skip: process.env.BARBEROS_INTEGRATION !== "1", timeout: 90000 },
  async () => {
    const url = new URL(process.env.DATABASE_URL);
    assert.equal(url.pathname, "/barberos");
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
    const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
    const cuentas = [], perfiles = [], servicios = [];
    let tokenAdmin, consultas = 0;
    const tablas = ["roles", "users", "services", "barber_profiles", "barber_services", "weekly_work_intervals", "schedule_blocks"];
    const before = {};
    function sinPrivados(value, publico = false) {
      if (value && typeof value === "object") for (const [key, nested] of Object.entries(value)) {
        assert.ok(!/password|hash/i.test(key), "Sin credenciales en respuestas");
        if (publico) assert.ok(!["userId", "email", "phone", "reason", "user", "scheduleVersion"].includes(key),
          "Sin datos privados en respuestas públicas");
        sinPrivados(nested, publico);
      }
    }
    async function request(label, method, path, body, token = tokenAdmin) {
      const r = await fetch(baseUrl + path, {
        method, headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(token ? { Authorization: "Bearer " + token } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10000),
      });
      const text = await r.text(), data = text ? JSON.parse(text) : null;
      for (const cuenta of cuentas) assert.ok(!text.includes(cuenta.password), "Sin contraseñas de prueba");
      sinPrivados(data);
      consultas++;
      console.log(label + ": HTTP " + r.status);
      return { r, data };
    }
    async function http(label, method, path, body, expected, token = tokenAdmin, publico = false) {
      const result = await request(label, method, path, body, token);
      assert.equal(result.r.status, expected, label);
      if (publico) sinPrivados(result.data, true);
      return result.data?.datos;
    }
    let fecha = sumarDias(fechaLocal(), 1);
    while (diaSemana(fecha) !== 1) fecha = sumarDias(fecha, 1);
    const rango = "?from=" + fecha + "&to=" + sumarDias(fecha, 6);
    const availability = (id, sid, date = fecha) => "/api/barbers/" + id + "/availability?date=" + date + "&serviceId=" + sid;
    try {
      await db.connect();
      for (const tabla of tablas) before[tabla] = (await db.query("SELECT * FROM " + tabla + " ORDER BY id")).rows;
      const admin = await crearCuentaPrueba(db, "ADMIN"); cuentas.push(admin);
      const barber = await crearCuentaPrueba(db, "BARBER"); cuentas.push(barber);
      const other = await crearCuentaPrueba(db, "BARBER"); cuentas.push(other);
      const client = await crearCuentaPrueba(db, "CLIENT"); cuentas.push(client);
      const disabled = await crearCuentaPrueba(db, "BARBER"); cuentas.push(disabled);
      await desactivarCuentaPrueba(db, disabled);
      tokenAdmin = await iniciarSesionPrueba(admin);
      const tokenBarber = await iniciarSesionPrueba(barber), tokenOther = await iniciarSesionPrueba(other);

      await http("Catálogo de barberos público", "GET", "/api/barbers", undefined, 200, null, true);
      await http("Agenda propia sin perfil", "GET", "/api/barbers/me/schedule", undefined, 404, tokenBarber);
      await http("Alta sin token", "POST", "/api/barbers", {}, 401, null);
      await http("Alta BARBER prohibida", "POST", "/api/barbers", {}, 403, tokenBarber);
      await http("UUID inválido", "GET", "/api/barbers/invalido", undefined, 400, null);
      await http("Cuenta inexistente", "POST", "/api/barbers", { userId: crypto.randomUUID(), displayName: "Prueba" }, 400);
      await http("CLIENT no elegible", "POST", "/api/barbers", { userId: client.id, displayName: "Prueba" }, 409);
      await http("Cuenta desactivada no elegible", "POST", "/api/barbers", { userId: disabled.id, displayName: "Prueba" }, 409);
      await http("Nombre vacío", "POST", "/api/barbers", { userId: barber.id, displayName: " " }, 400);
      const perfil = await http("Crear perfil BARBER", "POST", "/api/barbers",
        { userId: barber.id, displayName: "Barbero de prueba", bio: "Datos profesionales" }, 201);
      perfiles.push(perfil.id);
      const perfilAdmin = await http("Crear perfil ADMIN", "POST", "/api/barbers",
        { userId: admin.id, displayName: "Administrador que atiende" }, 201);
      perfiles.push(perfilAdmin.id);
      const perfilOtro = await http("Crear segundo perfil", "POST", "/api/barbers",
        { userId: other.id, displayName: "Otro barbero de prueba" }, 201);
      perfiles.push(perfilOtro.id);
      await http("Perfil duplicado", "POST", "/api/barbers", { userId: barber.id, displayName: "Duplicado" }, 409);
      await http("Consultar perfil público", "GET", "/api/barbers/" + perfil.id, undefined, 200, null, true);
      const editado = await http("Editar perfil", "PATCH", "/api/barbers/" + perfil.id, { displayName: "Nombre profesional actualizado", bio: null }, 200);
      assert.equal(editado.displayName, "Nombre profesional actualizado");
      await http("PATCH perfil vacío", "PATCH", "/api/barbers/" + perfil.id, {}, 400);
      await http("No cambiar usuario del perfil", "PATCH", "/api/barbers/" + perfil.id, { userId: admin.id }, 400);
      await http("Lista administrativa", "GET", "/api/barbers/admin", undefined, 200);
      await http("Lista administrativa sin token", "GET", "/api/barbers/admin", undefined, 401, null);
      await http("Lista administrativa BARBER", "GET", "/api/barbers/admin", undefined, 403, tokenBarber);

      const marca = crypto.randomUUID();
      const corte = await http("Crear servicio de prueba", "POST", "/api/services",
        { name: "Corte agenda " + marca, price: "10.50", durationMin: 30 }, 201); servicios.push(corte.id);
      const largo = await http("Crear servicio largo", "POST", "/api/services",
        { name: "Servicio largo " + marca, price: "20.00", durationMin: 60 }, 201); servicios.push(largo.id);
      const inactivo = await http("Crear servicio a desactivar", "POST", "/api/services",
        { name: "Servicio inactivo " + marca, price: "0", durationMin: 15 }, 201); servicios.push(inactivo.id);
      await http("Desactivar servicio ficticio", "DELETE", "/api/services/" + inactivo.id, undefined, 204);
      await http("Asignaciones duplicadas", "PUT", "/api/barbers/" + perfil.id + "/services", { serviceIds: [corte.id, corte.id] }, 400);
      await http("Asignación inexistente", "PUT", "/api/barbers/" + perfil.id + "/services", { serviceIds: [crypto.randomUUID()] }, 400);
      await http("Asignación inactiva", "PUT", "/api/barbers/" + perfil.id + "/services", { serviceIds: [inactivo.id] }, 400);
      await http("Asignar servicios", "PUT", "/api/barbers/" + perfil.id + "/services", { serviceIds: [corte.id, largo.id] }, 200);
      const publicServices = await http("Servicios por barbero públicos", "GET", "/api/barbers/" + perfil.id + "/services", undefined, 200, null, true);
      assert.equal(publicServices.length, 2);
      assert.equal(publicServices.find((s) => s.id === corte.id).price, "10.50");
      await http("Retirar asignación lógicamente", "PUT", "/api/barbers/" + perfil.id + "/services", { serviceIds: [corte.id] }, 200);
      await http("Reactivar sin duplicar", "PUT", "/api/barbers/" + perfil.id + "/services", { serviceIds: [corte.id, largo.id] }, 200);
      assert.equal((await db.query("SELECT count(*)::int AS n FROM barber_services WHERE barber_id=$1", [perfil.id])).rows[0].n, 2);

      const pathSemana = "/api/barbers/" + perfil.id + "/schedule";
      let agenda = await http("Consultar jornada inicial", "GET", pathSemana + rango, undefined, 200);
      const intervals = [{ weekday: 1, start: "09:00", end: "13:00" }, { weekday: 1, start: "14:00", end: "18:00" }];
      agenda = await http("Guardar jornada partida", "PUT", pathSemana, { version: agenda.version, intervals }, 200);
      assert.equal(agenda.intervals.length, 2);
      const own = await http("BARBER consulta su agenda", "GET", "/api/barbers/me/schedule" + rango, undefined, 200, tokenBarber);
      assert.equal(own.barberId, perfil.id);
      await http("BARBER no consulta otro perfil", "GET", pathSemana + rango, undefined, 403, tokenOther);
      await http("BARBER no cambia horarios", "PUT", pathSemana, { version: agenda.version, intervals: [] }, 403, tokenBarber);
      await http("Agenda privada sin token", "GET", pathSemana, undefined, 401, null);
      await http("No inyectar otro usuario en agenda propia", "GET", "/api/barbers/me/schedule?userId=" + other.id, undefined, 400, tokenBarber);
      await http("Semana superpuesta", "PUT", pathSemana,
        { version: agenda.version, intervals: [{ weekday: 1, start: "09:00", end: "12:00" }, { weekday: 1, start: "11:00", end: "13:00" }] }, 400);
      await http("Semana invertida", "PUT", pathSemana,
        { version: agenda.version, intervals: [{ weekday: 1, start: "12:00", end: "09:00" }] }, 400);
      await http("Sin versión", "PUT", pathSemana, { intervals }, 400);
      const race = await Promise.all([
        request("Semana concurrente A", "PUT", pathSemana, { version: agenda.version, intervals }),
        request("Semana concurrente B", "PUT", pathSemana, { version: agenda.version, intervals: intervals.slice(0, 1) }),
      ]);
      assert.deepEqual(race.map((r) => r.r.status).sort(), [200, 409]);
      agenda = await http("Consultar versión vigente", "GET", pathSemana + rango, undefined, 200);
      agenda = await http("Restaurar jornada de prueba", "PUT", pathSemana, { version: agenda.version, intervals }, 200);
      let slots = await http("Disponibilidad pública partida", "GET", availability(perfil.id, corte.id), undefined, 200, null, true);
      assert.equal(slots.slots.length, 30);
      assert.equal(slots.considersAppointments, false);
      assert.equal(slots.slots[0].startsAt, instanteLocal(fecha, 540).toISOString());
      assert.ok(slots.slots.every((s) => new Date(s.endsAt) - new Date(s.startsAt) === 30 * 60000));
      const dayOff = await http("Día libre semanal", "GET", availability(perfil.id, corte.id, sumarDias(fecha, 1)), undefined, 200, null, true);
      assert.equal(dayOff.slots.length, 0);
      await http("Servicio no asignado", "GET", availability(perfil.id, inactivo.id), undefined, 404, null);
      await http("Fecha inválida", "GET", "/api/barbers/" + perfil.id + "/availability?date=2026-02-30&serviceId=" + corte.id, undefined, 400, null);
      await http("Rango demasiado grande", "GET", pathSemana + "?from=" + fecha + "&to=" + sumarDias(fecha, 40), undefined, 400);

      const pathBlocks = "/api/barbers/" + perfil.id + "/blocks";
      await http("Bloqueo sin zona", "POST", pathBlocks, { startsAt: fecha + "T10:00:00", endsAt: fecha + "T11:00:00" }, 400);
      await http("Bloqueo invertido", "POST", pathBlocks,
        { startsAt: instanteLocal(fecha, 660).toISOString(), endsAt: instanteLocal(fecha, 600).toISOString() }, 400);
      const block = await http("Bloqueo parcial", "POST", pathBlocks,
        { startsAt: instanteLocal(fecha, 600).toISOString(), endsAt: instanteLocal(fecha, 660).toISOString(), kind: "BREAK", reason: "Motivo privado de prueba" }, 201);
      slots = await http("Disponibilidad descuenta bloqueo", "GET", availability(perfil.id, corte.id), undefined, 200, null, true);
      assert.equal(slots.slots.length, 25);
      assert.ok(slots.slots.every((s) => !seSuperponen(Date.parse(s.startsAt), Date.parse(s.endsAt),
        Date.parse(block.startsAt), Date.parse(block.endsAt))));
      await http("Editar bloqueo", "PATCH", pathBlocks + "/" + block.id, { reason: "Motivo actualizado" }, 200);
      await http("No editar bloqueo ajeno", "PATCH", "/api/barbers/" + perfilOtro.id + "/blocks/" + block.id, { reason: "No permitido" }, 404);
      const blocks = await http("Listar bloqueos ADMIN", "GET", pathBlocks + rango, undefined, 200);
      assert.equal(blocks.length, 1);
      await http("Bloqueos privados sin token", "GET", pathBlocks + rango, undefined, 401, null);
      await http("BARBER no administra bloqueos", "POST", pathBlocks, { date: fecha }, 403, tokenBarber);
      const full = await http("Día libre completo", "POST", pathBlocks, { date: fecha, kind: "TIME_OFF" }, 201);
      assert.equal(full.startsAt, instanteLocal(fecha).toISOString());
      assert.equal(full.endsAt, instanteLocal(sumarDias(fecha, 1)).toISOString());
      const fullDb = (await db.query("SELECT starts_at,ends_at FROM schedule_blocks WHERE id=$1", [full.id])).rows[0];
      assert.equal(fullDb.starts_at.toISOString(), full.startsAt);
      slots = await http("Día bloqueado sin slots", "GET", availability(perfil.id, corte.id), undefined, 200, null, true);
      assert.equal(slots.slots.length, 0);
      await http("Baja lógica de ausencia", "DELETE", pathBlocks + "/" + full.id, undefined, 204);
      assert.equal((await db.query("SELECT active FROM schedule_blocks WHERE id=$1", [full.id])).rows[0].active, false);
      slots = await http("Disponibilidad recuperada", "GET", availability(perfil.id, corte.id), undefined, 200, null, true);
      assert.equal(slots.slots.length, 25);
      await http("Repetir baja de bloqueo", "DELETE", pathBlocks + "/" + full.id, undefined, 404);

      await http("Asignar servicio al ADMIN barbero", "PUT", "/api/barbers/" + perfilAdmin.id + "/services", { serviceIds: [corte.id] }, 200);
      const adminAgenda = await http("ADMIN consulta su agenda profesional", "GET", "/api/barbers/me/schedule" + rango, undefined, 200);
      assert.equal(adminAgenda.barberId, perfilAdmin.id);
      assert.equal((await db.query("SELECT r.name FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1", [admin.id])).rows[0].name, "ADMIN");
      await http("Desactivar perfil ADMIN", "DELETE", "/api/barbers/" + perfilAdmin.id, undefined, 204);
      await http("Cuenta ADMIN conserva sesión", "GET", "/api/auth/me", undefined, 200);
      assert.equal((await db.query("SELECT enabled FROM users WHERE id=$1", [admin.id])).rows[0].enabled, true);

      await http("Desactivar perfil BARBER", "DELETE", "/api/barbers/" + perfil.id, undefined, 204);
      await http("Perfil inactivo no público", "GET", "/api/barbers/" + perfil.id, undefined, 404, null);
      await http("Inactivo sin disponibilidad", "GET", availability(perfil.id, corte.id), undefined, 404, null);
      const inactiveAdmin = await http("ADMIN consulta perfil inactivo", "GET", "/api/barbers/admin/" + perfil.id, undefined, 200);
      assert.equal(inactiveAdmin.active, false);
      await http("Reactivar perfil", "PATCH", "/api/barbers/" + perfil.id, { active: true }, 200);
      await http("Cuenta BARBER desactivada", "DELETE", "/api/users/" + barber.id, undefined, 204);
      await http("Cuenta desactivada oculta perfil", "GET", "/api/barbers/" + perfil.id, undefined, 404, null);
      await http("No reactivar perfil con cuenta deshabilitada", "PATCH", "/api/barbers/" + perfil.id, { active: true }, 409);
      await http("JWT del BARBER desactivado rechazado", "GET", "/api/barbers/me/schedule", undefined, 401, tokenBarber);
      const globalList = await request("Catálogo final público", "GET", "/api/barbers", undefined, null);
      assert.equal(globalList.r.status, 200);
      sinPrivados(globalList.data, true);
      assert.ok(!globalList.data.datos.some((p) => p.id === perfil.id || p.id === perfilAdmin.id));

      for (const tabla of tablas) {
        let rows;
        if (tabla === "users") rows = (await db.query("SELECT * FROM users WHERE NOT(id=ANY($1::uuid[])) ORDER BY id", [cuentas.map((c) => c.id)])).rows;
        else if (tabla === "services") rows = (await db.query("SELECT * FROM services WHERE NOT(id=ANY($1::uuid[])) ORDER BY id", [servicios])).rows;
        else if (tabla === "barber_profiles") rows = (await db.query("SELECT * FROM barber_profiles WHERE NOT(id=ANY($1::uuid[])) ORDER BY id", [perfiles])).rows;
        else if (["barber_services", "weekly_work_intervals", "schedule_blocks"].includes(tabla)) {
          rows = (await db.query("SELECT * FROM " + tabla + " WHERE NOT(barber_id=ANY($1::uuid[])) ORDER BY id", [perfiles])).rows;
        } else rows = (await db.query("SELECT * FROM " + tabla + " ORDER BY id")).rows;
        assert.ok(JSON.stringify(rows) === JSON.stringify(before[tabla]), "Datos preexistentes intactos: " + tabla);
      }
      console.log("Peticiones fase 4 verificadas: " + consultas);
      console.log("Registros preexistentes conservados en todas las tablas");
    } finally {
      try {
        for (const tabla of ["barber_services", "weekly_work_intervals", "schedule_blocks"]) {
          await db.query("UPDATE " + tabla + " SET active=false WHERE barber_id=ANY($1::uuid[])", [perfiles]);
        }
        await db.query("UPDATE barber_profiles SET active=false WHERE id=ANY($1::uuid[])", [perfiles]);
        await db.query("UPDATE services SET active=false WHERE id=ANY($1::uuid[])", [servicios]);
        for (const cuenta of cuentas) await desactivarCuentaPrueba(db, cuenta);
      } finally { await db.end(); }
    }
  });
