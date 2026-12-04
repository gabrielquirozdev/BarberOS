import type { ErrorRequestHandler } from "express";
import { Prisma } from "../../generated/prisma/client";
import { env } from "../../config/env";
import { ZodError } from "zod";

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof ZodError) {
        return res.status(400).json({
            error: "Datos inválidos",
            issues: error.issues.map(({ path, message }) => ({
                path: path.join("."),
                message,
            })),
        });
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2025") {
            return res.status(404).json({ error: "Registro no encontrado" });
        }

        if (error.code === "P2002") {
            return res.status(409).json({ error: "Ya existe un registro con esos datos" });
        }
    }

    console.error(error);
    const message =
        env.NODE_ENV === "development" && error instanceof Error
            ? error.message
            : "Error interno del servidor";

    return res.status(500).json({ error: message });
};
