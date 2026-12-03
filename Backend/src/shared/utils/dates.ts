export const ZONA_BARBERIA = "America/Argentina/Buenos_Aires";
const formateador = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONA_BARBERIA, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
function partes(instante: Date) {
  return Object.fromEntries(formateador.formatToParts(instante).map((p) => [p.type, p.value]));
}
export function fechaLocal(instante = new Date()) {
  const p = partes(instante);
  return `${p.year}-${p.month}-${p.day}`;
}
export function sumarDias(fecha: string, dias: number) {
  return new Date(Date.parse(fecha + "T00:00:00Z") + dias * 86_400_000).toISOString().slice(0, 10);
}
export function diaSemana(fecha: string) {
  return new Date(fecha + "T00:00:00Z").getUTCDay() || 7;
}
export function minutoHora(hora: string) {
  const [h, m] = hora.split(":").map(Number);
  return h! * 60 + m!;
}
export function horaMinuto(minuto: number) {
  return `${String(Math.floor(minuto / 60)).padStart(2, "0")}:${String(minuto % 60).padStart(2, "0")}`;
}
export function instanteLocal(fecha: string, minuto = 0): Date {
  const objetivo = Date.parse(fecha + "T00:00:00Z") + minuto * 60_000;
  if (!Number.isFinite(objetivo)) throw new RangeError("Fecha local inválida.");
  let valor = objetivo;
  for (let intento = 0; intento < 4; intento++) {
    const p = partes(new Date(valor));
    const representado = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day),
      Number(p.hour), Number(p.minute), Number(p.second));
    const diferencia = objetivo - representado;
    if (diferencia === 0) return new Date(valor);
    valor += diferencia;
  }
  throw new RangeError("La hora local no puede representarse en la zona de la barbería.");
}
export function seSuperponen(inicioA: number, finA: number, inicioB: number, finB: number) {
  return inicioA < finB && inicioB < finA;
}
