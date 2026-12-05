import { randomBytes } from "node:crypto";
import { argon2id, hash, verify } from "argon2";
import { prisma } from "../../shared/db/connection";
import { credencialesInvalidas, sesionInvalida } from "./auth.errors";
import { esquemaRol, type DatosLogin } from "./auth.schemas";
import { generarToken, DURACION_TOKEN_SEGUNDOS } from "./auth.tokens";

const camposIdentidad = {
  id: true,
  name: true,
  surname: true,
  email: true,
  phone: true,
  enabled: true,
  roleId: true,
  role: { select: { id: true, name: true } },
} as const;

export type IdentidadUsuario = {
  id: string;
  name: string;
  surname: string;
  email: string;
  phone: string | null;
  enabled: boolean;
  roleId: string;
  role: { id: string; name: import("./auth.schemas").Rol };
};

let hashAuxiliar: Promise<string> | undefined;
function obtenerHashAuxiliar() {
  hashAuxiliar ??= hash(randomBytes(32).toString("hex"), {
    type: argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1,
  });
  return hashAuxiliar;
}

export async function iniciarSesion(datos: DatosLogin) {
  const usuario = await prisma.user.findUnique({
    where: { email: datos.email },
    select: { ...camposIdentidad, passwordHash: true },
  });
  // Verificar también cuando no existe la cuenta reduce diferencias evidentes de tiempo.
  const hashGuardado = usuario?.passwordHash ?? await obtenerHashAuxiliar();
  const coincide = await verify(hashGuardado, datos.password);
  if (!usuario || !coincide || !usuario.enabled
    || !["ADMIN", "BARBER"].includes(usuario.role.name)) {
    throw credencialesInvalidas();
  }
  const { passwordHash: _hash, ...identidad } = usuario;
  return {
    accessToken: generarToken(usuario.id),
    tokenType: "Bearer",
    expiresIn: DURACION_TOKEN_SEGUNDOS,
    usuario: identidad,
  };
}

export async function obtenerIdentidad(id: string): Promise<IdentidadUsuario> {
  const usuario = await prisma.user.findUnique({
    where: { id },
    select: camposIdentidad,
  });
  if (!usuario || !usuario.enabled) throw sesionInvalida();
  const rol = esquemaRol.safeParse(usuario.role.name);
  if (!rol.success) throw sesionInvalida();
  return { ...usuario, role: { ...usuario.role, name: rol.data } };
}
