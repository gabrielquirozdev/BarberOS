const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ZodError } = require("zod");
const { instanteLocal, fechaLocal, diaSemana, sumarDias, seSuperponen } = require("../src/shared/utils/dates.ts");
const { calcularSlots } = require("../src/modules/schedules/availability.ts");
const { esquemaSemana, esquemaDisponibilidad, esquemaCrearBloqueo, esquemaRango } = require("../src/modules/schedules/schedules.schemas.ts");
const { esquemaAsignaciones, esquemaCrearBarbero } = require("../src/modules/barbers/barbers.schemas.ts");
const fecha = "2026-12-07";
const antes = new Date("2000-01-01T00:00:00Z");
const jornada = [{ startMinute: 540, endMinute: 780 }, { startMinute: 840, endMinute: 1080 }];

test("Buenos Aires: fecha y medianoche se convierten a UTC", () => {
  assert.equal(instanteLocal(fecha, 0).toISOString(), "2026-12-07T03:00:00.000Z");
  assert.equal(instanteLocal(fecha, 540).toISOString(), "2026-12-07T12:00:00.000Z");
  assert.equal(instanteLocal(fecha, 1440).toISOString(), "2026-12-08T03:00:00.000Z");
  assert.equal(fechaLocal(new Date("2026-12-07T02:59:00Z")), "2026-12-06");
  assert.equal(diaSemana(fecha), 1);
  assert.equal(sumarDias("2026-12-31", 1), "2027-01-01");
});
test("Jornada partida: el servicio no atraviesa el descanso ni el cierre", () => {
  const slots = calcularSlots(fecha, jornada, [], 30, antes);
  assert.equal(slots.length, 30);
  assert.equal(slots.at(-1).startsAt, "2026-12-07T20:30:00.000Z");
  assert.ok(slots.every((s) => new Date(s.endsAt) - new Date(s.startsAt) === 30 * 60000));
  assert.ok(!slots.some((s) => s.startsAt === "2026-12-07T15:45:00.000Z"));
});
test("Bloqueo parcial excluye todo servicio que lo atraviesa", () => {
  const blocks = [{ startsAt: instanteLocal(fecha, 600), endsAt: instanteLocal(fecha, 660) }];
  const slots = calcularSlots(fecha, jornada, blocks, 30, antes);
  assert.equal(slots.length, 25);
  assert.ok(slots.some((s) => s.startsAt === instanteLocal(fecha, 570).toISOString()));
  assert.ok(slots.some((s) => s.startsAt === instanteLocal(fecha, 660).toISOString()));
  assert.ok(slots.every((s) => !seSuperponen(Date.parse(s.startsAt), Date.parse(s.endsAt),
    blocks[0].startsAt.getTime(), blocks[0].endsAt.getTime())));
});
test("Día libre semanal y bloqueo completo producen cero slots", () => {
  assert.equal(calcularSlots(fecha, [], [], 30, antes).length, 0);
  assert.equal(calcularSlots(fecha, jornada,
    [{ startsAt: instanteLocal(fecha), endsAt: instanteLocal(fecha, 1440) }], 30, antes).length, 0);
});
test("Intervalos consecutivos se unen para un servicio completo", () => {
  assert.equal(calcularSlots(fecha,
    [{ startMinute: 540, endMinute: 600 }, { startMinute: 600, endMinute: 660 }],
    [], 90, antes).length, 3);
});
test("No ofrecer horarios pasados ni duraciones inválidas", () => {
  const slots = calcularSlots(fecha, [{ startMinute: 540, endMinute: 600 }], [], 30, instanteLocal(fecha, 550));
  assert.equal(slots[0].startsAt, instanteLocal(fecha, 555).toISOString());
  assert.throws(() => calcularSlots(fecha, jornada, [], 0), RangeError);
});
for (const [nombre, intervals] of [
  ["superposición", [{ weekday: 1, start: "09:00", end: "12:00" }, { weekday: 1, start: "11:00", end: "13:00" }]],
  ["duplicados", [{ weekday: 1, start: "09:00", end: "12:00" }, { weekday: 1, start: "09:00", end: "12:00" }]],
  ["intervalo invertido", [{ weekday: 1, start: "12:00", end: "09:00" }]],
  ["intervalo vacío", [{ weekday: 1, start: "09:00", end: "09:00" }]],
  ["hora inválida", [{ weekday: 1, start: "25:00", end: "26:00" }]],
  ["día inválido", [{ weekday: 0, start: "09:00", end: "12:00" }]],
]) test("Zod rechaza " + nombre, () => assert.throws(() => esquemaSemana.parse({ version: 0, intervals }), ZodError));
test("Zod acepta horarios partidos, semana vacía y cierre 24:00", () => {
  assert.equal(esquemaSemana.parse({ version: 0, intervals: [
    { weekday: 1, start: "09:00", end: "13:00" }, { weekday: 1, start: "14:00", end: "18:00" },
  ] }).intervals.length, 2);
  assert.equal(esquemaSemana.parse({ version: 0, intervals: [] }).intervals.length, 0);
  assert.equal(esquemaSemana.parse({ version: 0, intervals: [{ weekday: 1, start: "23:00", end: "24:00" }] }).intervals[0].endMinute, 1440);
});
test("Zod exige versión y evita asignaciones duplicadas", () => {
  assert.throws(() => esquemaSemana.parse({ intervals: [] }), ZodError);
  assert.throws(() => esquemaAsignaciones.parse({ serviceIds: ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000001"] }), ZodError);
});
test("Zod rechaza fechas imposibles, rango extenso y claves desconocidas", () => {
  assert.throws(() => esquemaRango.parse({ from: "2026-02-30" }), ZodError);
  assert.throws(() => esquemaRango.parse({ from: "2026-01-01", to: "2026-03-01" }), ZodError);
  assert.throws(() => esquemaCrearBarbero.parse({ userId: "invalido", displayName: " " }), ZodError);
  assert.throws(() => esquemaDisponibilidad.parse({ date: "2026-02-30", serviceId: "invalido" }), ZodError);
});
test("Bloqueos requieren date o ambos instantes con zona; sin mezclarlos", () => {
  assert.equal(esquemaCrearBloqueo.parse({ date: fecha }).kind, "UNAVAILABLE");
  assert.throws(() => esquemaCrearBloqueo.parse({ startsAt: fecha + "T09:00:00" }), ZodError);
  assert.throws(() => esquemaCrearBloqueo.parse({ date: fecha, startsAt: fecha + "T09:00:00Z", endsAt: fecha + "T10:00:00Z" }), ZodError);
});
