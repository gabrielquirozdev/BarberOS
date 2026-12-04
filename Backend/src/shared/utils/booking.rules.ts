import { fechaLocal, sumarDias } from "./dates";
export const DIAS_RESERVA = 7;
export function fechaReservable(fecha: string, ahora = new Date()) {
  const hoy = fechaLocal(ahora);
  return fecha >= hoy && fecha <= sumarDias(hoy, DIAS_RESERVA);
}
