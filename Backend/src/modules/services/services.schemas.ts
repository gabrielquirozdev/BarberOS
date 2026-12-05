import { z } from "zod";

const nombre = z.string().trim().min(1).max(100).regex(/^[^\u0000]*$/u);
const descripcion = z.string().trim().max(500).regex(/^[^\u0000]*$/u).nullable();

// Decimal(10, 2): hasta ocho dígitos enteros y dos decimales.
// Se exige texto para no perder precisión al interpretar números JSON.
const precio = z.string().regex(
  /^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/u,
  { error: 'El precio debe ser texto decimal entre "0" y "99999999.99", con hasta dos decimales.' },
);
const duracion = z.int().positive().max(2_147_483_647);

export const esquemaIdServicio = z.strictObject({ id: z.uuid() });

export const esquemaCrearServicio = z.strictObject({
  name: nombre,
  description: descripcion.optional(),
  price: precio,
  durationMin: duracion,
});

export const esquemaActualizarServicio = z.strictObject({
  name: nombre.optional(),
  description: descripcion.optional(),
  price: precio.optional(),
  durationMin: duracion.optional(),
}).refine(
  (datos) => Object.values(datos).some((valor) => valor !== undefined),
  { error: "Debés enviar al menos un campo permitido para actualizar." },
);

const enteroDeConsulta = z.string().regex(
  /^[1-9]\d*$/u,
  { error: "Debe ser un número entero positivo." },
).transform(Number).pipe(z.int().positive());

export const esquemaPaginacionServicios = z.strictObject({
  pagina: enteroDeConsulta.pipe(z.number().max(1_000_000)).default(1),
  limite: enteroDeConsulta.pipe(z.number().max(100)).default(20),
});

export const opcionesValidacion = { error: z.locales.es().localeError };

export type DatosCrearServicio = z.infer<typeof esquemaCrearServicio>;
export type DatosActualizarServicio = z.infer<typeof esquemaActualizarServicio>;
export type PaginacionServicios = z.infer<typeof esquemaPaginacionServicios>;
