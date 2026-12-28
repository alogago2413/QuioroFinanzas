import { PAGO_USUAL, porSemanas, periodoDeFecha, periodoDelDia, periodosDe, type Pago, type Periodo } from '../shared/periodos.ts';
import type { Consultas } from './db.ts';

/** Cómo le pagan a la persona. Quien no lo ha dicho lleva el mes por quincenas. */
export async function pagoDe(q: Consultas, uid: number): Promise<Pago> {
  const fila = await q.uno<{ valor: string }>("SELECT valor FROM ajustes_usuario WHERE user_id = ? AND clave = 'pago'", [uid]);
  return fila ? JSON.parse(fila.valor) as Pago : PAGO_USUAL;
}
export interface Calendario { pago: Pago; periodos: Periodo[]; deLinea: (p: { quincena: number; dia: number }) => number; deFecha: (fecha: string) => number }
/** Las partes de un mes. Por quincenas manda la que la persona escogió en la línea; si no, el día. */
export function calendario(mes: string, pago: Pago): Calendario {
  const periodos = periodosDe(mes, pago);
  const quincenas = periodos.length === 2 && !porSemanas(pago.forma);
  return { pago, periodos, deLinea: (p) => (quincenas ? p.quincena : periodoDelDia(periodos, p.dia)), deFecha: (fecha) => periodoDeFecha(periodos, mes, fecha) };
}
