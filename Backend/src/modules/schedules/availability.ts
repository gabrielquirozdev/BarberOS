import { instanteLocal, seSuperponen } from "../../shared/utils/dates";

export const PASO_MINUTOS = 15;
export function calcularSlots(
  fecha: string,
  intervalos: { startMinute: number; endMinute: number }[],
  bloqueos: { startsAt: Date; endsAt: Date }[],
  duracion: number,
  ahora = new Date(),
) {
  if (!Number.isInteger(duracion) || duracion <= 0) throw new RangeError("Duración inválida.");
  const unidos: { startMinute: number; endMinute: number }[] = [];
  for (const intervalo of [...intervalos].sort((a, b) => a.startMinute - b.startMinute)) {
    const ultimo = unidos.at(-1);
    if (ultimo && intervalo.startMinute <= ultimo.endMinute) {
      ultimo.endMinute = Math.max(ultimo.endMinute, intervalo.endMinute);
    } else unidos.push({ ...intervalo });
  }
  const slots: { startsAt: string; endsAt: string }[] = [];
  for (const intervalo of unidos) {
    const cierre = instanteLocal(fecha, intervalo.endMinute).getTime();
    for (let minuto = intervalo.startMinute; minuto < intervalo.endMinute; minuto += PASO_MINUTOS) {
      const inicio = instanteLocal(fecha, minuto).getTime();
      const fin = inicio + duracion * 60_000;
      if (fin > cierre || inicio < ahora.getTime()) continue;
      if (bloqueos.some((b) => seSuperponen(inicio, fin, b.startsAt.getTime(), b.endsAt.getTime()))) continue;
      slots.push({ startsAt: new Date(inicio).toISOString(), endsAt: new Date(fin).toISOString() });
    }
  }
  return slots;
}
