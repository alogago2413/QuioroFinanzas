import { Hono } from 'hono';
import { z } from 'zod';
import * as f from '../campos.ts';
import { actualizar, insertar, obtener } from '../crud.ts';
import { db, transaccion, type Consultas } from '../db.ts';
import { ErrorApi, idDe, leerCuerpo } from '../errores.ts';
import type { Entorno } from '../seguridad.ts';

interface Deuda { id: number; saldo: number; tasa: number; moneda: string; activo: number }
interface Pago { id: number; deuda_id: number; fecha: string; monto: number; interes: number; capital: number; movimiento_id: number | null; nota: string }

/** Interés del mes sobre el saldo (tasa anual / 12) y el resto a capital, salvo que se indique el interés. */
export async function pagarDeuda(q: Consultas, uid: number, deudaId: number, d: { fecha: string; monto: number; interes?: number | null; movimiento_id?: number | null; nota: string }): Promise<void> {
  const deuda = await obtener<Deuda>(q, 'deudas', uid, deudaId);
  const interes = Math.min(d.interes ?? Math.round(deuda.saldo * deuda.tasa / 1200), d.monto);
  const capital = Math.min(d.monto - interes, deuda.saldo);
  await insertar(q, 'deuda_pagos', uid, { deuda_id: deudaId, fecha: d.fecha, monto: d.monto, interes, capital, movimiento_id: d.movimiento_id ?? null, nota: d.nota });
  await q.correr('UPDATE deudas SET saldo = saldo - ? WHERE id = ? AND user_id = ?', [capital, deudaId, uid]);
}
export async function quitarPagosDeMovimientos(q: Consultas, uid: number, movimientos: number[]): Promise<void> {
  for (const id of movimientos) {
    for (const p of await q.todos<Pago>('SELECT * FROM deuda_pagos WHERE movimiento_id = ? AND user_id = ?', [id, uid])) await quitarPago(q, uid, p);
  }
}
async function quitarPago(q: Consultas, uid: number, p: Pago): Promise<void> {
  await q.correr('UPDATE deudas SET saldo = saldo + ? WHERE id = ? AND user_id = ?', [p.capital, p.deuda_id, uid]);
  await q.correr('DELETE FROM deuda_pagos WHERE id = ? AND user_id = ?', [p.id, uid]);
}

export const deudas = new Hono<Entorno>();
const esquema = z.object({
  nombre: f.texto(), acreedor: f.opcional(80), moneda: f.moneda, monto_inicial: f.montoPositivo, saldo: f.monto, tasa: z.number().min(0).max(200),
  cuota: f.monto, dia: f.dia, inicio: f.fecha, en_presupuesto: f.si, activo: f.si, nota: f.opcional(),
});

deudas.get('/', async (c) => {
  const uid = c.get('usuario').id;
  const pagos = await db.todos<Pago>('SELECT * FROM deuda_pagos WHERE user_id = ? ORDER BY fecha DESC, id DESC', [uid]);
  return c.json((await db.todos<Deuda>('SELECT * FROM deudas WHERE user_id = ? ORDER BY activo DESC, saldo DESC', [uid]))
    .map((d) => ({ ...d, pagos: pagos.filter((p) => p.deuda_id === d.id) })));
});
deudas.post('/', async (c) => c.json({ id: await insertar(db, 'deudas', c.get('usuario').id, await leerCuerpo(c, esquema)) }, 201));
deudas.put('/:id', async (c) => { await actualizar(db, 'deudas', c.get('usuario').id, idDe(c), await leerCuerpo(c, esquema)); return c.json({ ok: true }); });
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
  const d = await leerCuerpo(c, z.object({ fecha: f.fecha, monto: f.montoPositivo, interes: f.monto.nullable().default(null), nota: f.opcional() }));
  await transaccion((t) => pagarDeuda(t, uid, id, d));
  return c.json({ ok: true }, 201);
});
deudas.delete('/pagos/:id', async (c) => {
  const uid = c.get('usuario').id;
  const p = await obtener<Pago>(db, 'deuda_pagos', uid, idDe(c));
  if (p.movimiento_id) throw new ErrorApi(409, 'Este pago se registró desde el presupuesto. Deshágalo ahí.');
  await transaccion((t) => quitarPago(t, uid, p));
  return c.json({ ok: true });
});
