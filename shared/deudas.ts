import { diasDelMes, mesDe } from './fechas.ts';

/**
 * Interés de una cuota, en céntimos. Cada deuda dice cómo se le calcula:
 * - Igual todos los meses: la tasa anual entre 12.
 * - Por días (`por_dias`): los días del mes de la cuota sobre 365, sin redondear hacia arriba. Así cobra la Junta de Ahorro.
 */
export function interesDeCuota(d: { saldo: number; tasa: number; por_dias: number }, fecha: string): number {
  return d.por_dias ? Math.floor(d.saldo * d.tasa * diasDelMes(mesDe(fecha)) / 36500 + 1e-6) : Math.round(d.saldo * d.tasa / 1200);
}
