import { Hono } from 'hono';
import { z } from 'zod';
import { interesDeCuota } from '../../shared/deudas.ts';
import * as f from '../campos.ts';
import { actualizar, insertar, obtener, verificarRefs } from '../crud.ts';
import { db, transaccion, type Consultas } from '../db.ts';
import { leerEmpresas } from '../empresas.ts';
import { ErrorApi, idDe, leerCuerpo } from '../errores.ts';
import type { Entorno } from '../seguridad.ts';

interface Deuda { id: number; saldo: number; tasa: number; por_dias: number; cargo: number; moneda: string; activo: number }
interface Pago { id: number; deuda_id: number; fecha: string; monto: number; interes: number; capital: number; movimiento_id: number | null; salario_id: number | null; nota: string }

/**
 * Interés del mes más la póliza u otro cargo de la cuota, y el resto a capital, salvo que se indique el interés.
 * Si la persona dice en cuánto quedó la deuda (`queda`), manda ese saldo: lo que no la bajó son intereses o cargos.
 */
export async function pagarDeuda(q: Consultas, uid: number, deudaId: number, d: { fecha: string; monto: number; interes?: number | null; queda?: number | null; movimiento_id?: number | null; salario_id?: number | null; extra?: number; nota: string }): Promise<void> {
  const deuda = await obtener<Deuda>(q, 'deudas', uid, deudaId);
  if (d.extra && d.monto - (d.interes ?? 0) > deuda.saldo) throw new ErrorApi(422, 'El abono es más de lo que debe.');
  if (d.queda != null && deuda.saldo - d.queda > d.monto) throw new ErrorApi(422, 'El saldo bajó más de lo que pagó. Corrija primero el saldo de la deuda y luego anote el pago.');
  const interes = d.queda != null ? d.monto - (deuda.saldo - d.queda) : Math.min(d.interes ?? (d.extra ? 0 : interesDeCuota(deuda, d.fecha) + deuda.cargo), d.monto);
  const capital = d.queda != null ? deuda.saldo - d.queda : Math.min(d.monto - interes, deuda.saldo);
  await insertar(q, 'deuda_pagos', uid, { deuda_id: deudaId, fecha: d.fecha, monto: d.monto, interes, capital, movimiento_id: d.movimiento_id ?? null, salario_id: d.salario_id ?? null, extra: d.extra ?? 0, nota: d.nota });
  await q.correr('UPDATE deudas SET saldo = saldo - ? WHERE id = ? AND user_id = ?', [capital, deudaId, uid]);
}
export async function quitarPagosDeMovimientos(q: Consultas, uid: number, movimientos: number[]): Promise<void> {
  if (!movimientos.length) return;
  for (const p of await q.todos<Pago>(`SELECT * FROM deuda_pagos WHERE user_id = ? AND movimiento_id IN (${movimientos.map(() => '?').join(', ')}) ORDER BY id DESC`, [uid, ...movimientos])) await quitarPago(q, uid, p);
}
/**
 * Los pagos que salen de un salario quedan igual a sus deducciones: se agregan los nuevos, se quitan los que ya no van
 * y los que no cambiaron se dejan como estaban, para no recalcular su interés con el saldo de hoy.
 */
export async function pagarDesdeSalario(q: Consultas, uid: number, salario: number, fecha: string, deducciones: { deuda_id: number; monto: number }[], nota: string): Promise<void> {
  const faltan = new Map(deducciones.map((d) => [d.deuda_id, d.monto]));
  for (const p of await q.todos<Pago>('SELECT * FROM deuda_pagos WHERE salario_id = ? AND user_id = ? ORDER BY id DESC', [salario, uid])) {
    if (p.fecha === fecha && faltan.get(p.deuda_id) === p.monto) faltan.delete(p.deuda_id);
    else await quitarPago(q, uid, p);
  }
  for (const [deuda, monto] of faltan) await pagarDeuda(q, uid, deuda, { fecha, monto, salario_id: salario, nota });
}
/** Lo que se rebaja del salario no se paga otra vez en el presupuesto: sale de los meses abiertos si todavía no tiene pagos. */
const quitarDelPresupuesto = (q: Consultas, uid: number, deuda: number) => q.correr(
  `DELETE FROM partidas WHERE user_id = ? AND tipo = 'deuda' AND ref_id = ? AND hecho = 0
    AND NOT EXISTS (SELECT 1 FROM movimientos m WHERE m.partida_id = partidas.id)
    AND NOT EXISTS (SELECT 1 FROM meses x WHERE x.user_id = partidas.user_id AND x.mes = partidas.mes AND x.cerrado = 1)`, [uid, deuda]);
async function quitarPago(q: Consultas, uid: number, p: Pago): Promise<void> {
  await q.correr('UPDATE deudas SET saldo = saldo + ? WHERE id = ? AND user_id = ?', [p.capital, p.deuda_id, uid]);
  await q.correr('DELETE FROM deuda_pagos WHERE id = ? AND user_id = ?', [p.id, uid]);
}

/** Quién la rebaja del salario. Con un solo trabajo no hace falta preguntarlo. */
async function empresaQueRebaja(q: Consultas, uid: number, d: { en_planilla: number; empresa_id: number | null }): Promise<number | null> {
  if (!d.en_planilla) return null;
  await verificarRefs(q, uid, [['empresas', d.empresa_id]]);
  if (d.empresa_id) return d.empresa_id;
  const suyas = (await leerEmpresas(q, uid)).filter((e) => e.activo);
  return suyas.length === 1 ? suyas[0]!.id : null;
}
export const deudas = new Hono<Entorno>();
const esquema = z.object({
  nombre: f.texto(), acreedor: f.opcional(80), moneda: f.moneda, monto_inicial: f.monto.default(0), saldo: f.monto, tasa: z.number().min(0).max(200).default(0), tasa_sabida: z.boolean().default(true).transform(Number),
  cuota: f.monto, cargo: f.monto.default(0), dia: f.dia, inicio: f.fecha, en_presupuesto: f.si, en_planilla: f.si.default(0), por_dias: f.si.default(0), activo: f.si, nota: f.opcional(), empresa_id: f.ref,
}).transform((d) => ({ ...d, empresa_id: d.en_planilla ? d.empresa_id : null, monto_inicial: d.monto_inicial || d.saldo, tasa: d.tasa_sabida ? d.tasa : 0, en_presupuesto: d.en_planilla ? 0 : d.en_presupuesto })) // sin monto original se parte del saldo
  .refine((d) => !d.en_planilla || d.moneda === 'CRC', { path: ['moneda'], error: 'debe ser colones para rebajarla de la planilla' })
  .refine((d) => !d.cargo || d.cargo < d.cuota, { path: ['cargo'], error: 'debe ser menor que la cuota' })
  .refine((d) => d.monto_inicial > 0, { path: ['saldo'], error: 'debe ser mayor que cero' });

deudas.get('/', async (c) => {
  const uid = c.get('usuario').id;
  const pagos = await db.todos<Pago>('SELECT * FROM deuda_pagos WHERE user_id = ? ORDER BY fecha DESC, id DESC', [uid]);
  return c.json((await db.todos<Deuda>('SELECT * FROM deudas WHERE user_id = ? ORDER BY activo DESC, saldo DESC', [uid]))
    .map((d) => ({ ...d, pagos: pagos.filter((p) => p.deuda_id === d.id) })));
});
deudas.post('/', async (c) => {
  const uid = c.get('usuario').id;
  const d = await leerCuerpo(c, esquema);
  return c.json({ id: await insertar(db, 'deudas', uid, { ...d, empresa_id: await empresaQueRebaja(db, uid, d) }) }, 201);
});
deudas.put('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const d = await leerCuerpo(c, esquema);
  await transaccion(async (t) => {
    await actualizar(t, 'deudas', uid, idDe(c), { ...d, empresa_id: await empresaQueRebaja(t, uid, d) });
    if (d.en_planilla) await quitarDelPresupuesto(t, uid, idDe(c));
  });
  return c.json({ ok: true });
});
/** Lo que cambia a cada rato: el saldo que la persona ve en el banco o la tienda, su plan de abono extra y por dónde se paga la cuota. */
deudas.patch('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const d = await leerCuerpo(c, z.union([z.strictObject({ saldo: f.monto }), z.strictObject({ extra: f.monto }), z.strictObject({ forma: z.enum(['presupuesto', 'planilla', 'aparte']) })]));
  await transaccion(async (t) => {
    if ('saldo' in d || 'extra' in d) return actualizar(t, 'deudas', uid, idDe(c), d);
    if (d.forma === 'planilla' && (await obtener<Deuda>(t, 'deudas', uid, idDe(c))).moneda !== 'CRC') throw new ErrorApi(422, 'Solo una deuda en colones se puede rebajar de la planilla.');
    await actualizar(t, 'deudas', uid, idDe(c), { en_presupuesto: Number(d.forma === 'presupuesto'), en_planilla: Number(d.forma === 'planilla'), empresa_id: await empresaQueRebaja(t, uid, { en_planilla: Number(d.forma === 'planilla'), empresa_id: null }) });
    if (d.forma === 'planilla') await quitarDelPresupuesto(t, uid, idDe(c));
  });
  return c.json({ ok: true });
});
deudas.delete('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const d = await obtener<Deuda>(db, 'deudas', uid, idDe(c));
  await transaccion(async (t) => {
    if (await t.uno("SELECT 1 x FROM partidas WHERE user_id = ? AND tipo = 'deuda' AND ref_id = ? LIMIT 1", [uid, d.id])) {
      throw new ErrorApi(409, 'Esta deuda está en el presupuesto de algún mes. Desactívela para conservar el historial.');
    }
    await t.correr('DELETE FROM deuda_pagos WHERE user_id = ? AND deuda_id = ?', [uid, d.id]);
    await t.correr('DELETE FROM deudas WHERE user_id = ? AND id = ?', [uid, d.id]);
  });
  return c.json({ ok: true });
});
deudas.post('/:id/pagos', async (c) => {
  const uid = c.get('usuario').id;
  const id = idDe(c);
  const d = await leerCuerpo(c, z.object({ fecha: f.fecha, monto: f.montoPositivo, interes: f.monto.nullable().default(null), queda: f.monto.nullable().default(null), extra: f.si.default(0), nota: f.opcional() }));
  await transaccion((t) => pagarDeuda(t, uid, id, d));
  return c.json({ ok: true }, 201);
});
deudas.delete('/pagos/:id', async (c) => {
  const uid = c.get('usuario').id;
  const p = await obtener<Pago>(db, 'deuda_pagos', uid, idDe(c));
  if (p.movimiento_id) throw new ErrorApi(409, 'Este pago se registró desde el presupuesto. Deshágalo ahí.');
  if (p.salario_id) throw new ErrorApi(409, 'Este pago viene de un salario. Quite la deducción en ese salario.');
  await transaccion((t) => quitarPago(t, uid, p));
  return c.json({ ok: true });
});
