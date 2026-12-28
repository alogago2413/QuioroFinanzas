import { redondearConversion, type Moneda } from '../shared/dinero.ts';
import { hoy } from '../shared/fechas.ts';
import { config } from './config.ts';
import { db } from './db.ts';

/** Referencia oficial, común a todos. */
export interface Tasa { moneda: 'USD' | 'EUR'; colones: number; fecha: string; consultada: string }
/** Las monedas que maneja cada persona. `automatica` = sigue a Hacienda; si no, manda el valor que ella escribió. */
export interface TasaPersona { moneda: Moneda; colones: number; automatica: number; fecha: string }
const FUENTE = 'https://api.hacienda.go.cr/indicadores/tc'; // dirección fija: nunca viene del usuario
let ultimoIntento = 0;

export const listarTasas = () => db.todos<Tasa>('SELECT * FROM tasas ORDER BY moneda DESC');
export const tasasDe = (uid: number) => db.todos<TasaPersona>(
  `SELECT p.moneda, CASE WHEN p.automatica = 1 THEN COALESCE(t.colones, 0) ELSE p.colones END colones, p.automatica, CASE WHEN p.automatica = 1 THEN COALESCE(t.fecha, '') ELSE p.fecha END fecha
   FROM tasas_usuario p LEFT JOIN tasas t ON t.moneda = p.moneda WHERE p.user_id = ? ORDER BY p.rowid`, [uid]);

/** Movimientos que se anotaron cuando la persona aún no tenía tipo de cambio para esa moneda. */
export async function completarPendientes(uid: number): Promise<void> {
  for (const t of await tasasDe(uid)) {
    if (t.colones > 0) await db.correr('UPDATE movimientos SET monto_crc = CAST(ROUND(monto * ?) AS INTEGER) WHERE user_id = ? AND moneda = ? AND monto_crc = 0', [t.colones, uid, t.moneda]);
  }
}

/** Consulta a Hacienda una vez al día. Si falla, se sigue con la última tasa conocida. */
export async function actualizarTasas(forzar = false): Promise<{ ok: boolean; mensaje: string }> {
  const actuales = await listarTasas();
  if (!forzar && actuales.length === 2 && actuales.every((t) => hoy(new Date(t.consultada)) === hoy())) return { ok: true, mensaje: 'Ya están al día.' };
  if (Date.now() - ultimoIntento < (forzar ? 10_000 : 15 * 60_000)) return { ok: actuales.length > 0, mensaje: 'Se consultó hace un momento.' };
  ultimoIntento = Date.now();
  try {
    const r = await fetch(FUENTE, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (!r.ok) throw new Error(`Hacienda respondió ${r.status}`);
    const d = await r.json() as { dolar: { compra: { valor: number; fecha: string }; venta: { valor: number } }; euro: { colones: number; fecha: string } };
    const usd = Math.min(Number(d.dolar.compra.valor), Number(d.dolar.venta.valor));
    const eur = Number(d.euro.colones);
    if (!(usd > 0) || !(eur > 0)) throw new Error('Hacienda devolvió valores inválidos');
    const ahora = new Date().toISOString();
    for (const [moneda, colones, fecha] of [['USD', usd, d.dolar.compra.fecha], ['EUR', eur, d.euro.fecha]] as const) {
      await db.correr(`INSERT INTO tasas (moneda, colones, fecha, consultada) VALUES (?, ?, ?, ?)
        ON CONFLICT(moneda) DO UPDATE SET colones = excluded.colones, fecha = excluded.fecha, consultada = excluded.consultada`,
      [moneda, colones, String(fecha).slice(0, 10), ahora]);
      await db.correr(`UPDATE movimientos SET monto_crc = CAST(ROUND(monto * ?) AS INTEGER) WHERE moneda = ? AND monto_crc = 0
        AND user_id IN (SELECT user_id FROM tasas_usuario WHERE moneda = ? AND automatica = 1)`, [colones, moneda, moneda]);
    }
    return { ok: true, mensaje: 'Tipo de cambio de Hacienda actualizado.' };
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
export async function aColones(uid: number, monto: number, moneda: Moneda): Promise<number> {
  if (moneda === 'CRC') return monto;
  let tasa = (await tasasDe(uid)).find((t) => t.moneda === moneda);
  if (tasa?.automatica) { await actualizarTasas(); tasa = (await tasasDe(uid)).find((t) => t.moneda === moneda); }
  return tasa ? redondearConversion(monto, tasa.colones) : 0;
}
