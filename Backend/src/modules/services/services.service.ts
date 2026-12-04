//Logica de negocio y accseso a datos de los servicios
import { prisma } from "../../shared/db/connection";
import type {
    CreateServiceInput,
    UpdateServiceInput,
}   from "./services.schemas";

//Lista todos, o solo activos/ inactivos si se indica
export function listServices(active?: boolean) {
    return prisma.service.findMany({
        where: active === undefined ? {} : { active },
        orderBy: { name: "asc" },
    });
}

//Si no existe, Prisma lanza p2025 (el errorHandler lo traduce a 404)
export function getServiceById(id: string) {
    return prisma.service.findUniqueOrThrow({ where: { id } });
}

//Quita los campos con valor undefined (Prisma no los acepta)
function omitUndefined<T extends object>(obj: T) {
    return Object.fromEntries(
        Object.entries(obj).filter(([, value]) => value !== undefined),
    )   as { [K in keyof T]?: Exclude<T[K], undefined> };
}

export function createService(data: CreateServiceInput) {
    return prisma.service.create({
        data: {...data, description: data.description?? null},
    });
}

export function updateService(id: string, data: UpdateServiceInput) {
    return prisma.service.update({ where: { id }, data: omitUndefined(data) });
}

//Eliminación lógica: nunca se borra la fila
export function desactivateService(id: string) {
    return prisma.service.update({where: { id }, data: { active: false } });
}