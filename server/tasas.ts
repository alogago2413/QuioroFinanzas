import { redondearConversion, type Moneda } from '../shared/dinero.ts';
import { hoy } from '../shared/fechas.ts';
import { config } from './config.ts';
import { db } from './db.ts';

/** Referencia oficial, común a todos. */
export interface Tasa { moneda: 'USD'; compra: number; venta: number; fecha: string; consultada: string }
/** Las monedas que maneja cada persona. `automatica` = sigue a Hacienda; si no, manda el valor que ella escribió. */
export interface TasaPersona { moneda: Moneda; compra: number; venta: number; automatica: number; fecha: string }
/** compra: lo que le dan por una moneda que recibe o tiene. venta: lo que le cuesta una moneda que gasta o debe. */
export type Lado = 'compra' | 'venta';
export const ladoDe = (tipo: string): Lado => (tipo === 'ingreso' ? 'compra' : 'venta');
const FUENTE = 'https://api.hacienda.go.cr/indicadores/tc'; // dirección fija: nunca viene del usuario
let ultimoIntento = 0;

export const listarTasas = () => db.todos<Tasa>('SELECT * FROM tasas');
export const tasasDe = (uid: number) => db.todos<TasaPersona>(
  `SELECT p.moneda, CASE WHEN p.automatica = 1 THEN COALESCE(t.compra, 0) ELSE p.compra END compra,
   CASE WHEN p.automatica = 1 THEN COALESCE(t.venta, 0) ELSE p.venta END venta, p.automatica, CASE WHEN p.automatica = 1 THEN COALESCE(t.fecha, '') ELSE p.fecha END fecha
   FROM tasas_usuario p LEFT JOIN tasas t ON t.moneda = p.moneda WHERE p.user_id = ? ORDER BY p.rowid`, [uid]);

/** Movimientos que se anotaron cuando la persona aún no tenía tipo de cambio para esa moneda. */
export async function completarPendientes(uid: number): Promise<void> {
  for (const t of await tasasDe(uid)) {
    if (t.compra > 0) await db.correr(`UPDATE movimientos SET monto_crc = CAST(ROUND(monto * CASE tipo WHEN 'ingreso' THEN ? ELSE ? END) AS INTEGER)
      WHERE user_id = ? AND moneda = ? AND monto_crc = 0`, [t.compra, t.venta, uid, t.moneda]);
  }
}

/** Consulta el dólar a Hacienda una vez al día. Si falla, se sigue con la última tasa conocida. */
export async function actualizarTasas(forzar = false): Promise<{ ok: boolean; mensaje: string }> {
  const actuales = await listarTasas();
  if (!forzar && actuales.length > 0 && actuales.every((t) => hoy(new Date(t.consultada)) === hoy())) return { ok: true, mensaje: 'Ya están al día.' };
  if (Date.now() - ultimoIntento < (forzar ? 10_000 : 15 * 60_000)) return { ok: actuales.length > 0, mensaje: 'Se consultó hace un momento.' };
  ultimoIntento = Date.now();
  try {
    const r = await fetch(FUENTE, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (!r.ok) throw new Error(`Hacienda respondió ${r.status}`);
    const d = await r.json() as { dolar: { compra: { valor: number; fecha: string }; venta: { valor: number } } };
    const valores = [Number(d.dolar.compra.valor), Number(d.dolar.venta.valor)];
    const [compra, venta] = [Math.min(...valores), Math.max(...valores)];
    if (!(compra > 0 && Number.isFinite(venta))) throw new Error('Hacienda devolvió valores inválidos');
    await db.correr(`INSERT INTO tasas (moneda, compra, venta, fecha, consultada) VALUES ('USD', ?, ?, ?, ?)
      ON CONFLICT(moneda) DO UPDATE SET compra = excluded.compra, venta = excluded.venta, fecha = excluded.fecha, consultada = excluded.consultada`,
    [compra, venta, String(d.dolar.compra.fecha).slice(0, 10), new Date().toISOString()]);
    await db.correr(`UPDATE movimientos SET monto_crc = CAST(ROUND(monto * CASE tipo WHEN 'ingreso' THEN ? ELSE ? END) AS INTEGER) WHERE moneda = 'USD' AND monto_crc = 0
      AND user_id IN (SELECT user_id FROM tasas_usuario WHERE moneda = 'USD' AND automatica = 1)`, [compra, venta]);
    return { ok: true, mensaje: 'Dólar de Hacienda actualizado.' };
  } catch (e) {
    console.warn(JSON.stringify({ nivel: 'aviso', evento: 'tasas', detalle: String(e) }));
    return { ok: false, mensaje: 'No se pudo consultar a Hacienda. Se mantiene el último tipo de cambio.' };
  }
}

/** En segundo plano: la pantalla no espera a Hacienda. En Vercel lo hace la tarea diaria, porque al responder se congela el proceso. */
export function actualizarTasasDespues(): void {
  if (!config.enVercel) void actualizarTasas();
}

/** Usa el tipo de cambio de la persona. Devuelve 0 si no lo ha definido; se completa cuando lo haga. */
export async function aColones(uid: number, monto: number, moneda: Moneda, lado: Lado): Promise<number> {
  if (moneda === 'CRC') return monto;
  let tasa = (await tasasDe(uid)).find((t) => t.moneda === moneda);
  if (tasa?.automatica) { await actualizarTasas(); tasa = (await tasasDe(uid)).find((t) => t.moneda === moneda); }
  return tasa ? redondearConversion(monto, tasa[lado]) : 0;
}
