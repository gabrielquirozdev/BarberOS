import { z } from "zod";
import { fechaReservable } from "../../shared/utils/booking.rules";
import { fechaLocal, minutoHora, sumarDias } from "../../shared/utils/dates";

const fecha = z.iso.date().refine((valor) => valor >= "2000-01-01" && valor <= "2100-12-31",
  { error: "La fecha debe estar entre 2000 y 2100." });
const horaInicio = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u);
const horaFin = z.string().regex(/^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/u);
const intervalo = z.strictObject({
  weekday: z.int().min(1).max(7),
  start: horaInicio,
  end: horaFin,
}).transform((dato) => ({
  weekday: dato.weekday, startMinute: minutoHora(dato.start), endMinute: minutoHora(dato.end),
}));
export const esquemaSemana = z.strictObject({
  version: z.int().nonnegative(),
  intervals: z.array(intervalo).max(56),
}).superRefine((datos, contexto) => {
  const ordenados = [...datos.intervals].sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute);
  for (let i = 0; i < ordenados.length; i++) {
    const actual = ordenados[i]!;
    if (actual.startMinute >= actual.endMinute) {
      contexto.addIssue({ code: "custom", path: ["intervals"], message: "Cada intervalo debe comenzar antes de terminar." });
    }
    const anterior = ordenados[i - 1];
    if (anterior && anterior.weekday === actual.weekday && anterior.endMinute > actual.startMinute) {
      contexto.addIssue({ code: "custom", path: ["intervals"], message: "Los intervalos laborales no pueden superponerse." });
    }
  }
});
export const esquemaRango = z.strictObject({ from: fecha.optional(), to: fecha.optional() })
  .transform((valor) => {
    const from = valor.from ?? fechaLocal();
    return { from, to: valor.to ?? sumarDias(from, 30) };
  }).refine((valor) => valor.to >= valor.from && valor.to <= sumarDias(valor.from, 30),
    { error: "El rango debe estar ordenado y abarcar como máximo 31 fechas." });
export const esquemaDisponibilidad = z.strictObject({
  date: fecha.refine((valor) => fechaReservable(valor),
    { error: "La fecha debe ser hoy o estar dentro de los próximos 7 días." }),
  serviceId: z.uuid(),
});
const camposBloqueo = {
  date: fecha.optional(),
  startsAt: z.iso.datetime({ offset: true }).optional(),
  endsAt: z.iso.datetime({ offset: true }).optional(),
  kind: z.enum(["BREAK", "TIME_OFF", "UNAVAILABLE"]),
  reason: z.string().trim().max(500).regex(/^[^\u0000]*$/u).nullable().optional(),
};
export const esquemaCrearBloqueo = z.strictObject({
  ...camposBloqueo, kind: camposBloqueo.kind.default("UNAVAILABLE"),
}).refine((valor) => valor.date !== undefined
  ? valor.startsAt === undefined && valor.endsAt === undefined
  : valor.startsAt !== undefined && valor.endsAt !== undefined,
{ error: "Enviá date para un día completo, o startsAt y endsAt con zona horaria." });
export const esquemaActualizarBloqueo = z.strictObject({
  ...camposBloqueo, kind: camposBloqueo.kind.optional(),
}).refine((valor) => Object.values(valor).some((v) => v !== undefined),
  { error: "Debés enviar al menos un campo permitido." })
  .refine((valor) => valor.date === undefined || (valor.startsAt === undefined && valor.endsAt === undefined),
    { error: "No combines date con startsAt o endsAt." });
export const esquemaIdsBloqueo = z.strictObject({ id: z.uuid(), blockId: z.uuid() });
export const opcionesValidacion = { error: z.locales.es().localeError };
export type Semana = z.infer<typeof esquemaSemana>;
export type Rango = z.infer<typeof esquemaRango>;
export type DatosBloqueo = z.infer<typeof esquemaCrearBloqueo>;
export type CambiosBloqueo = z.infer<typeof esquemaActualizarBloqueo>;
