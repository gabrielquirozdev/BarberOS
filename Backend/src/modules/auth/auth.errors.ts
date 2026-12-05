export class ErrorAutenticacion extends Error {
  constructor(
    public readonly codigo: string,
    public readonly estado: 401 | 403 | 409,
    mensaje: string,
  ) {
    super(mensaje);
    this.name = "ErrorAutenticacion";
  }
}

export function credencialesInvalidas() {
  return new ErrorAutenticacion("CREDENCIALES_INVALIDAS", 401, "Credenciales inválidas.");
}
export function sesionInvalida() {
  return new ErrorAutenticacion("SESION_INVALIDA", 401, "Sesión inválida o expirada.");
}
