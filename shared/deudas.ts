import { diasDelMes, mesDe } from './fechas.ts';

/**
 * Interés de una cuota, en céntimos. Cada deuda dice cómo se le calcula:
 * - Igual todos los meses: la tasa anual entre 12.
 * - Por días (`por_dias`): los días del mes de la cuota sobre 365, sin redondear hacia arriba. Así cobra la Junta de Ahorro.
 */
export function interesDeCuota(d: { saldo: number; tasa: number; por_dias: number }, fecha: string): number {
  return d.por_dias ? Math.floor(d.saldo * d.tasa * diasDelMes(mesDe(fecha)) / 36500 + 1e-6) : Math.round(d.saldo * d.tasa / 1200);
}

/**
 * Meses que faltan y lo que se irá en intereses y pólizas, pagando la cuota más `extra` cada mes, después de abonar `ahora`.
 * Es una estimación: usa la tasa anual entre 12. Devuelve null si con ese pago la deuda no baja.
 */
export function proyectar(d: { saldo: number; tasa: number; cuota: number; cargo: number }, extra = 0, ahora = 0): { meses: number; costo: number } | null {
  let saldo = d.saldo - ahora;
  let costo = 0;
  for (let meses = 0; meses <= 1200; meses += 1) {
    if (saldo <= 0) return { meses, costo };
    const interes = Math.round(saldo * d.tasa / 1200);
    const baja = d.cuota - d.cargo + extra - interes;
    if (baja <= 0) return null;
    saldo -= baja;
    costo += interes + d.cargo;
  }
  return null;
}
