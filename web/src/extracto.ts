import { leerMonto } from '../../shared/dinero.ts';
import { esFecha } from '../../shared/fechas.ts';
import { llano, type Tabla } from './hoja.ts';

export const COLUMNAS = {
  fecha: /^(fecha|date|dia)/, comercio: /^(descripcion|detalle|concepto|comercio|transaccion|movimiento|referencia y)/, debito: /^(debito|cargo|retiro|salida|egreso|debe)/, credito: /^(credito|abono|deposito|entrada|ingreso|haber)/, monto: /^(monto|importe|valor|colones|dolares)/, tipo: /^(tipo|d c|signo|naturaleza)/,
};
export type Columna = keyof typeof COLUMNAS;
export interface Renglon { fecha: string; tipo: 'gasto' | 'ingreso'; monto: number; comercio: string }
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const INGLES: Record<string, number> = { jan: 1, apr: 4, aug: 8, dec: 12, set: 9 };

/** Cada banco escribe la fecha a su modo. `mesPrimero`: 12/30/2026 en vez de 30/12/2026. */
export function leerFecha(texto: string, mesPrimero = false): string | null {
  const t = texto.trim().split(/[ T](?=\d{1,2}:)/)[0]!;
  const armar = (a: number, m: number, d: number) => { const f = `${a < 100 ? 2000 + a : a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; return esFecha(f) ? f : null; };
  let x = t.match(/^(\d{4})[-/.]?(\d{1,2})[-/.]?(\d{1,2})$/);
  if (x) return armar(Number(x[1]), Number(x[2]), Number(x[3]));
  x = t.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/);
  if (x) return mesPrimero ? armar(Number(x[3]), Number(x[1]), Number(x[2])) : armar(Number(x[3]), Number(x[2]), Number(x[1]));
  x = llano(t).match(/^(\d{1,2}) (?:de )?([a-z]{3})[a-z]* (?:de |del )?(\d{2}|\d{4})$/);
  const mes = x ? MESES.indexOf(x[2]!) + 1 || INGLES[x[2]!] || 0 : 0;
  return x && mes ? armar(Number(x[3]), mes, Number(x[1])) : null;
}
const conMesPrimero = (fechas: string[]): boolean => {
  const partes = fechas.map((f) => f.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ]\d/)).filter((x) => x !== null);
  return partes.some((x) => Number(x[2]) > 12) && !partes.some((x) => Number(x[1]) > 12);
};
/** Con su signo. Menos adelante o atrás, o entre paréntesis, es negativo. */
function conSigno(t: string): number {
  const negativo = /^\s*\(.*\)\s*$|^[^\d]*[-−]|[-−]\s*$/.test(t);
  const n = leerMonto(t.replace(/[()\-−+]/g, ''))?.centimos ?? 0;
  return negativo ? -n : n;
}
/** Nunca se guarda el número completo de una tarjeta o cuenta. */
const sinNumero = (t: string) => t.replace(/\d(?:[ -]?\d){11,}/g, (n) => `•• ${n.slice(-4)}`);
/** Filas del banco que sí son movimientos. Los saldos, totales y encabezados no traen fecha o monto y quedan fuera. */
export function leerExtracto(tabla: Tabla, titulos: number, col: Record<Columna, number>, positivoEs: 'gasto' | 'ingreso'): Renglon[] {
  const filas = tabla.slice(titulos + 1);
  const de = (f: string[], k: Columna) => (col[k] >= 0 ? f[col[k]] ?? '' : '');
  const mesPrimero = conMesPrimero(filas.map((f) => de(f, 'fecha')));
  return filas.flatMap((f): Renglon[] => {
    const fecha = leerFecha(de(f, 'fecha'), mesPrimero);
    if (!fecha) return [];
    // Positivo: entra. Un cargo en negativo es una devolución, igual que en la hoja del banco.
    const debito = Math.abs(conSigno(de(f, 'debito'))), credito = Math.abs(conSigno(de(f, 'credito')));
    let monto = credito - debito;
    if (col.debito < 0 && col.credito < 0) {
      const m = conSigno(de(f, 'monto')), tipo = llano(de(f, 'tipo'));
      monto = /^(d|db|deb|debito|cargo|retiro|compra)\b/.test(tipo) ? -Math.abs(m) : /^(c|cr|cre|credito|abono|deposito)\b/.test(tipo) ? Math.abs(m) : positivoEs === 'ingreso' ? m : -m;
    }
    if (!monto) return [];
    return [{ fecha, tipo: monto > 0 ? 'ingreso' : 'gasto', monto: Math.abs(monto), comercio: sinNumero(de(f, 'comercio').replace(/\s+/g, ' ')).slice(0, 120) }];
  });
}
