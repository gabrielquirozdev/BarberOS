import { z } from "zod";
import { fechaLocal, sumarDias } from "../../shared/utils/dates";
import { fechaReservable } from "../../shared/utils/booking.rules";
const ids = z.array(z.uuid()).min(1).max(5).refine(
  (v) => new Set(v).size === v.length, { error: "Los servicios no pueden repetirse." });
const fecha = z.iso.date();
const texto = z.string().trim().min(1).max(100).regex(/^[^\u0000-\u001f\u007f]*$/u);
const telefono = z.string().trim().max(40).transform((v) => v.replace(/[ ()-]/gu, ""))
  .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/u, { error: "Ingresá un teléfono internacional con + y entre 8 y 15 dígitos." }));
export const esquemaReserva = z.strictObject({
  serviceIds: ids,
  barberId: z.uuid().nullable().optional().default(null),
  startsAt: z.iso.datetime({ offset: true }).refine((v) => {
    const fecha = new Date(v);
    return fecha.getUTCSeconds() === 0 && fecha.getUTCMilliseconds() === 0;
  }, { error: "El inicio no debe contener segundos ni milisegundos." }).transform((v) => new Date(v)),
  quoteVersion: z.string().regex(/^[a-f0-9]{64}$/u),
  clientName: texto,
  clientPhone: telefono,
  notes: z.string().trim().max(500).regex(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]*$/u).nullable().optional().default(null),
});
export const esquemaDisponibilidadTurnos = z.strictObject({
  date: fecha.refine((v) => fechaReservable(v), { error: "La fecha debe ser hoy o estar dentro de los próximos 7 días." }),
  serviceIds: z.string().max(200).transform((v) => v.split(",")).pipe(ids),
  barberId: z.uuid().optional(),
});
export const esquemaSecreto = z.string().regex(/^[A-Za-z0-9_-]{43}$/u).refine(
  (v) => Buffer.from(v, "base64url").length === 32 && Buffer.from(v, "base64url").toString("base64url") === v,
  { error: "Se requiere una clave aleatoria de 32 bytes en base64url." },
);
export const esquemaIdTurno = z.strictObject({ id: z.uuid() });
export const esquemaEstadoTurno = z.strictObject({ status: z.enum(["COMPLETED", "NO_SHOW"]) });
const entero = z.string().regex(/^[1-9]\d*$/u).transform(Number).pipe(z.int().positive());
export const esquemaFiltrosTurnos = z.strictObject({
  from: fecha.optional(), to: fecha.optional(), date: fecha.optional(),
  barberId: z.uuid().optional(),
  status: z.enum(["RESERVED", "COMPLETED", "CANCELLED", "NO_SHOW"]).optional(),
  pagina: entero.pipe(z.number().max(1_000_000)).default(1),
  limite: entero.pipe(z.number().max(100)).default(20),
}).refine((v) => !v.date || (!v.from && !v.to), { error: "Usá date o from/to, sin combinarlos." })
  .transform((v) => {
    const from = v.date ?? v.from ?? fechaLocal();
    return { ...v, from, to: v.date ?? v.to ?? from };
  }).refine((v) => v.to >= v.from && v.to <= sumarDias(v.from, 30),
    { error: "La consulta debe abarcar como máximo 31 fechas ordenadas." });
export const opcionesValidacion = { error: z.locales.es().localeError };
export type DatosReserva = z.infer<typeof esquemaReserva>;
export type FiltrosTurnos = z.infer<typeof esquemaFiltrosTurnos>;
