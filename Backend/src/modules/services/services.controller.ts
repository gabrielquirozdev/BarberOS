// Lee la request, llama al service y arma la response 
import type { Request, Response } from "express";
import * as servicesService from "./services.service";
import {
    createServiceSchema,
    updateServiceSchema,
    serviceIdParamsSchema,
    listServicesQuerySchema,
}   from "./services.schemas";

export async function list(req: Request, res: Response) {
    const { active } = listServicesQuerySchema.parse(req.query);
    res.json(await servicesService.listServices(active)); 
}

export async function getById(req: Request, res:Response) {
    const { id } = serviceIdParamsSchema.parse(req.params);
    res.json(await servicesService.getServiceById(id)); 
}

export async function create(req: Request, res: Response) {
    const data = createServiceSchema.parse(req.body);
    res.status(201).json(await servicesService.createService(data));
}

export async function update(req: Request, res: Response) {
    const { id } = serviceIdParamsSchema.parse(req.params);
    const data = updateServiceSchema.parse(req.body);
    res.json(await servicesService.updateService(id, data));
}

// Eliminación lógica: devuelve el servicio con active = false
export async function remove(req: Request, res: Response) {
    const { id } = serviceIdParamsSchema.parse(req.params);
    res.json(await servicesService.desactivateService(id));
}