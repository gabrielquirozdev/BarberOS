export class ErrorDominio extends Error {
  constructor(public readonly codigo: string, public readonly estado: 400 | 403 | 404 | 409, mensaje: string) {
    super(mensaje);
    this.name = "ErrorDominio";
  }
}
