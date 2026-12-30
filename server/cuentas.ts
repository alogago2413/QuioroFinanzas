import type { Moneda } from '../shared/dinero.ts';
import { normalizar } from './comercios.ts';
import { db, type Consultas } from './db.ts';
import { ErrorApi } from './errores.ts';
import { aColones, ladoDe, tasasDe, type Lado } from './tasas.ts';

/** Una cuenta es dinero en un banco; una tarjeta es una forma de pagar. La tarjeta puede estar ligada a una cuenta (`banco_id`). */
export type TipoCuenta = 'credito' | 'debito' | 'cuenta' | 'efectivo' | 'sinpe';
export const esTarjeta = (tipo: string): boolean => tipo === 'credito' || tipo === 'debito';
/** Lo que se paga con débito o SINPE sale de su cuenta. Una de crédito ligada solo indica desde dónde se paga. */
export const SUYAS = "(SELECT x.id FROM cuentas x WHERE x.id = cuentas.id OR (x.banco_id = cuentas.id AND x.tipo <> 'credito'))";
const EN_SU_MONEDA = 'CASE WHEN m.moneda = cuentas.moneda THEN m.monto ELSE m.monto_crc END';
export const SALE = `COALESCE(m.monto_cuenta, ${EN_SU_MONEDA})`;
export const ENTRA = `COALESCE(m.monto_destino, ${EN_SU_MONEDA})`;
/** NULL si la persona no quiso llevarlo. En una tarjeta de crédito, negativo es lo que debe. */
export const SALDO = `saldo_ref
  + COALESCE((SELECT SUM(CASE WHEN m.tipo = 'ingreso' THEN ${SALE} ELSE -${SALE} END) FROM movimientos m
      WHERE m.user_id = cuentas.user_id AND m.cuenta_id IN ${SUYAS} AND m.id > saldo_mov AND m.fecha >= saldo_fecha), 0)
  + COALESCE((SELECT SUM(${ENTRA}) FROM movimientos m
      WHERE m.user_id = cuentas.user_id AND m.cuenta_destino_id IN ${SUYAS} AND m.id > saldo_mov AND m.fecha >= saldo_fecha), 0) saldo`;

const NOMBRE_ID = "SELECT x.id FROM cuentas x WHERE x.user_id = ? AND (x.id = ? OR (x.banco_id = ? AND x.tipo <> 'credito'))";
/** Condición y valores para ver lo que pasó por una cuenta, con sus tarjetas de débito y SINPE. */
export const porCuenta = (uid: number, id: number): [string, number[]] => [`(cuenta_id IN (${NOMBRE_ID}) OR cuenta_destino_id IN (${NOMBRE_ID}))`, [uid, id, id, uid, id, id]];

export async function monedaPrincipal(uid: number): Promise<Moneda> {
  return (await db.uno<{ valor: Moneda }>("SELECT valor FROM ajustes_usuario WHERE user_id = ? AND clave = 'moneda'", [uid]))?.valor ?? 'CRC';
}

async function desdeColones(uid: number, colones: number, moneda: Moneda, lado: Lado): Promise<number> {
  const tasa = (await tasasDe(uid)).find((t) => t.moneda === moneda)?.[lado];
  if (!tasa || !colones) throw new ErrorApi(422, 'Falta un tipo de cambio para esta cuenta. Defínalo en Monedas o escriba el monto que le cobraron.');
  return Math.max(1, Math.round(colones / tasa));
}
interface ParaConvertir { tipo: string; monto: number; moneda: Moneda; cuenta_id: number | null; cuenta_destino_id?: number | null; cobrado?: number | null; recibido?: number | null }
export interface Montos { monto_crc: number; monto_cuenta: number | null; monto_destino: number | null }
/**
 * El mismo movimiento en colones y en la moneda de cada cuenta que toca. `cobrado` y `recibido` son lo que el banco aplicó de verdad;
 * sin ellos se calcula con el tipo de cambio de la persona. Consulta la red: va siempre fuera de una transacción.
 */
export async function montosDe(uid: number, m: ParaConvertir): Promise<Montos> {
  const monedaDe = async (id: number | null | undefined) => (id ? (await db.uno<{ moneda: Moneda }>('SELECT moneda FROM cuentas WHERE id = ? AND user_id = ?', [id, uid]))?.moneda : undefined);
  const [origen, destino] = await Promise.all([monedaDe(m.cuenta_id), monedaDe(m.cuenta_destino_id)]);
  const traslado = m.tipo === 'transferencia';
  const cobrado = (origen ?? 'CRC') === m.moneda ? null : m.cobrado || null;
  const recibido = !traslado || !destino || destino === m.moneda ? null : m.recibido || null;
  let monto_crc: number;
  if (m.moneda === 'CRC') monto_crc = m.monto;
  else if (cobrado && (origen ?? 'CRC') === 'CRC') monto_crc = cobrado;
  else if (recibido && destino === 'CRC') monto_crc = recibido;
  else monto_crc = await aColones(uid, m.monto, m.moneda, traslado && destino === 'CRC' ? 'compra' : ladoDe(m.tipo));
  const otra = (x: Moneda | undefined): x is Moneda => x !== undefined && x !== 'CRC' && x !== m.moneda;
  return {
    monto_crc,
    monto_cuenta: otra(origen) ? cobrado ?? await desdeColones(uid, monto_crc, origen, m.tipo === 'ingreso' ? 'venta' : 'compra') : null,
    monto_destino: traslado && otra(destino) ? recibido ?? await desdeColones(uid, monto_crc, destino, 'venta') : null,
  };
}

export interface TarjetaVista { id: number; nombre: string }
/** La tarjeta registrada que corresponde al texto de Wallet: por su nombre ahí, por su nombre aquí o por los últimos 4 dígitos. */
export async function reconocerTarjeta(q: Consultas, uid: number, texto: string): Promise<TarjetaVista | null> {
  const alias = normalizar(texto);
  if (!alias) return null;
  const tarjetas = await q.todos<TarjetaVista & { alias_norm: string; ultimos4: string }>("SELECT id, nombre, alias_norm, ultimos4 FROM cuentas WHERE user_id = ? AND tipo IN ('credito','debito') ORDER BY activo DESC, id", [uid]);
  const exacta = tarjetas.find((x) => x.alias_norm === alias) ?? tarjetas.find((x) => normalizar(x.nombre) === alias);
  if (exacta) return exacta;
  const conDigitos = (l: { ultimos4: string }[]) => l.filter((x) => x.ultimos4 && alias.split(' ').includes(x.ultimos4)) as typeof tarjetas;
  const porDigitos = conDigitos(tarjetas);
  // Si ninguna tarjeta los tiene, pueden ser los de una cuenta.
  const suyas = porDigitos.length ? porDigitos : conDigitos(await q.todos<TarjetaVista & { alias_norm: string; ultimos4: string }>("SELECT id, nombre, alias_norm, ultimos4 FROM cuentas WHERE user_id = ? AND tipo = 'cuenta' AND ultimos4 <> '' AND activo = 1 ORDER BY id", [uid]));
  return suyas.length === 1 ? suyas[0]! : null; // con dos iguales decide la persona
}
/** Al registrar o corregir una tarjeta, las compras que la esperaban la encuentran solas. */
export async function ligarPendientes(q: Consultas, uid: number): Promise<void> {
  for (const w of await q.todos<{ id: number; tarjeta: string }>("SELECT id, tarjeta FROM compras_wallet WHERE user_id = ? AND estado = 'pendiente' AND cuenta_id IS NULL AND tarjeta <> ''", [uid])) {
    const t = await reconocerTarjeta(q, uid, w.tarjeta);
    if (t) await q.correr('UPDATE compras_wallet SET cuenta_id = ? WHERE id = ? AND user_id = ?', [t.id, w.id, uid]);
  }
}
