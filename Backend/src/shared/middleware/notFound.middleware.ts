import type { RequestHandler } from "express";

export const notFound: RequestHandler = (req, res) => {
    res.status(404).json({
        error: `Ruta no encontrada: ${req.method} ${req.originalUrl}`,
    });
};
