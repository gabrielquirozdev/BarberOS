//Esquemas de Zod para validar los datos de servicios
import { z } from "zod";

//Crear: lo que el cliente DEBE mandar
export const createServiceSchema = z.object({
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().min(1).max(500).optional(),
    durationMin: z.number().int().positive().max(480), // hasta 8 horas
    price: z.number().positive().max(999999999.99), 
});

//Modificar: todo opcional pero al menos un campo
export const updateServiceSchema = createServiceSchema
    .partial()
    .refine((data) => Object.keys(data).length > 0, {
        message: "Envia al menos un campo para modificar",
    });

//El :id de la URL
export const serviceIdParamsSchema = z.object({
    id: z.uuid(),
});

export type CreateServiceInput = z.infer<typeof createServiceSchema>;
export type UpdateServiceInput = z.infer<typeof updateServiceSchema>;

//Query de GET /api/services: ?active=true | ?active=false
export const listServicesQuerySchema = z.object({
    active: z
        .enum(["true", "false"])
        .transform((v) => v== "true")
        .optional(),
});