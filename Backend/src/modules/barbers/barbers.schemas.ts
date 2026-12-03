import { z } from "zod";

const nombre = z.string().trim().min(1).max(100).regex(/^[^\u0000]*$/u);
const bio = z.string().trim().max(500).regex(/^[^\u0000]*$/u).nullable();
export const esquemaIdBarbero = z.strictObject({ id: z.uuid() });
export const esquemaCrearBarbero = z.strictObject({
  userId: z.uuid(), displayName: nombre, bio: bio.optional(),
});
export const esquemaActualizarBarbero = z.strictObject({
  displayName: nombre.optional(), bio: bio.optional(), active: z.boolean().optional(),
}).refine((datos) => Object.values(datos).some((v) => v !== undefined),
  { error: "Debés enviar al menos un campo permitido para actualizar." });
const entero = z.string().regex(/^[1-9]\d*$/u).transform(Number).pipe(z.int().positive());
export const esquemaPaginacionBarberos = z.strictObject({
  pagina: entero.pipe(z.number().max(1_000_000)).default(1),
  limite: entero.pipe(z.number().max(100)).default(20),
});
export const esquemaAsignaciones = z.strictObject({
  serviceIds: z.array(z.uuid()).max(100).refine((ids) => new Set(ids).size === ids.length,
    { error: "No se permiten servicios repetidos." }),
});
export const opcionesValidacion = { error: z.locales.es().localeError };
export type DatosCrearBarbero = z.infer<typeof esquemaCrearBarbero>;
export type DatosActualizarBarbero = z.infer<typeof esquemaActualizarBarbero>;
export type PaginacionBarberos = z.infer<typeof esquemaPaginacionBarberos>;
