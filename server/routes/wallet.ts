import { Hono } from 'hono';
import { z } from 'zod';
import * as f from '../campos.ts';
import { aprender, normalizar } from '../comercios.ts';
import { insertar, obtener, verificarRefs } from '../crud.ts';
import { db, transaccion, type Consultas } from '../db.ts';
import { camposDestino, resolverDestino } from '../destino.ts';
import { ErrorApi, idDe, leerCuerpo } from '../errores.ts';
import type { Entorno } from '../seguridad.ts';
import type { Moneda } from '../../shared/dinero.ts';
import { ligarPendientes, montosDe, type Montos } from '../cuentas.ts';

/** Compras que mandó Apple Wallet. No cuentan en nada hasta que la persona las aprueba. */
export const wallet = new Hono<Entorno>();

export interface CompraWallet {
  id: number; tipo: 'gasto' | 'ingreso'; fecha: string; hora: string; monto: number; moneda: Moneda; cuenta_id: number | null; categoria_id: number | null;
  comercio: string; tarjeta: string; id_externo: string | null; estado: 'pendiente' | 'aprobada' | 'rechazada'; movimiento_id: number | null;
}

wallet.get('/', async (c) => {
  const estado = z.enum(['pendiente', 'rechazada']).catch('pendiente').parse(c.req.query('estado'));
  return c.json(await db.todos('SELECT * FROM compras_wallet WHERE user_id = ? AND estado = ? ORDER BY fecha DESC, hora DESC, id DESC LIMIT 200', [c.get('usuario').id, estado]));
});

export async function compraPendiente(q: Consultas, uid: number, id: number): Promise<CompraWallet> {
  const w = await obtener<CompraWallet>(q, 'compras_wallet', uid, id);
  if (w.estado !== 'pendiente') throw new ErrorApi(409, w.estado === 'aprobada' ? 'Esta compra ya se aprobó.' : 'Esta compra está rechazada. Recupérela primero.');
  return w;
}
/** Convierte la compra en un movimiento. `montos` se calcula antes, fuera de la transacción. */
export async function aprobarCompra(t: Consultas, uid: number, w: CompraWallet, montos: Montos, datos: { partida_id: number | null; categoria_id: number | null; mes: string; en_presupuesto: number; comercio?: string; cuenta_id?: number | null; nota?: string }): Promise<number> {
  const id = await insertar(t, 'movimientos', uid, {
    tipo: w.tipo, fecha: w.fecha, hora: w.hora, monto: w.monto, moneda: w.moneda, ...montos, origen: 'atajo', id_externo: w.id_externo,
    comercio: datos.comercio || w.comercio, cuenta_id: datos.cuenta_id === undefined ? w.cuenta_id : datos.cuenta_id, nota: datos.nota ?? '',
    partida_id: datos.partida_id, categoria_id: datos.categoria_id, mes: datos.mes, en_presupuesto: datos.en_presupuesto, creado: new Date().toISOString(),
  });
  await t.correr("UPDATE compras_wallet SET estado = 'aprobada', movimiento_id = ? WHERE id = ? AND user_id = ?", [id, w.id, uid]);
  return id;
}

wallet.post('/:id/aprobar', async (c) => {
  const uid = c.get('usuario').id;
  const id = idDe(c);
  const d = await leerCuerpo(c, z.object({ ...camposDestino, comercio: f.texto(), cuenta_id: f.ref, nota: f.opcional(), recordar: z.boolean().default(false),
    moneda: f.moneda.unwrap().optional(), cobrado: f.montoPositivo.nullable().default(null), recordar_tarjeta: z.boolean().default(false) }));
  const previa = await compraPendiente(db, uid, id);
  await verificarRefs(db, uid, [['cuentas', d.cuenta_id], ['categorias', d.categoria_id]]);
  const moneda = d.moneda ?? previa.moneda;
  const montos = await montosDe(uid, { ...previa, moneda, cuenta_id: d.cuenta_id, cobrado: d.cobrado });
  const movimiento = await transaccion(async (t) => {
    const w = await compraPendiente(t, uid, id);
    const destino = await resolverDestino(t, uid, w.tipo, w.fecha, d);
    if (d.recordar && destino.categoria_id && w.tipo === 'gasto') await aprender(t, uid, w.comercio, destino.categoria_id);
    if (d.recordar_tarjeta && d.cuenta_id && w.tarjeta) {
      await t.correr("UPDATE cuentas SET alias_wallet = '', alias_norm = '' WHERE user_id = ? AND alias_norm = ? AND id <> ?", [uid, normalizar(w.tarjeta), d.cuenta_id]);
      await t.correr("UPDATE cuentas SET alias_wallet = ?, alias_norm = ? WHERE id = ? AND user_id = ? AND tipo IN ('credito','debito')", [w.tarjeta.slice(0, 80), normalizar(w.tarjeta), d.cuenta_id, uid]);
      await ligarPendientes(t, uid);
    }
    return aprobarCompra(t, uid, { ...w, moneda }, montos, { ...destino, comercio: d.comercio, cuenta_id: d.cuenta_id, nota: d.nota });
  });
  return c.json({ id: movimiento }, 201);
});

/** Rechazar no borra: queda en Rechazadas por si fue un error, y evita que la misma compra vuelva a entrar. */
wallet.post('/:id/rechazar', async (c) => {
  const w = await compraPendiente(db, c.get('usuario').id, idDe(c));
  await db.correr("UPDATE compras_wallet SET estado = 'rechazada' WHERE id = ? AND user_id = ? AND estado = 'pendiente'", [w.id, c.get('usuario').id]);
  return c.json({ ok: true });
});
wallet.post('/:id/recuperar', async (c) => {
  const r = await db.correr("UPDATE compras_wallet SET estado = 'pendiente' WHERE id = ? AND user_id = ? AND estado = 'rechazada'", [idDe(c), c.get('usuario').id]);
  if (!r.filas) throw new ErrorApi(404, 'No se encontró la compra.');
  return c.json({ ok: true });
});
