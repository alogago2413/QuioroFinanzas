import { Hono } from 'hono';
import { z } from 'zod';
import { sumarMeses } from '../../shared/fechas.ts';
import * as f from '../campos.ts';
import { aprender } from '../comercios.ts';
import { actualizar, insertar, obtener, verificarRefs } from '../crud.ts';
import { db, transaccion, type Args } from '../db.ts';
import { camposDestino, resolverDestino, type Destino } from '../destino.ts';
import { ErrorApi, idDe, leerCuerpo } from '../errores.ts';
import type { Entorno } from '../seguridad.ts';
import { aColones, ladoDe } from '../tasas.ts';
import { quitarPagosDeMovimientos } from './deudas.ts';

export const movimientos = new Hono<Entorno>();
const POR_PAGINA = 50;

movimientos.get('/', async (c) => {
  const uid = c.get('usuario').id;
  const q = c.req.query();
  const donde = ['user_id = ?'];
  const args: Args = [uid];
  const filtro = (sql: string, ...valores: Args) => { donde.push(sql); args.push(...valores); };
  // `mes` es por fecha; `plan`, lo que se tomó en cuenta en el presupuesto de ese mes aunque la fecha sea de otro.
  if (q.mes) filtro('fecha >= ? AND fecha < ?', `${f.mes.parse(q.mes)}-01`, `${sumarMeses(q.mes, 1)}-01`);
  if (q.plan) filtro('mes = ? AND en_presupuesto = 1', f.mes.parse(q.plan));
  if (q.origen) filtro('origen = ?', q.origen);
  if (q.cuenta) filtro('(cuenta_id = ? OR cuenta_destino_id = ?)', Number(q.cuenta) || 0, Number(q.cuenta) || 0);
  if (q.categoria === 'sin') filtro('categoria_id IS NULL');
  else if (q.categoria) filtro('categoria_id = ?', Number(q.categoria) || 0);
  if (q.tipo) filtro('tipo = ?', q.tipo);
  if (q.partida) {
    // Un gasto del día a día suma lo ligado a él y, además, las compras sin ligar de su categoría.
    const p = await obtener<{ id: number; mes: string; sobre: number; categoria_id: number | null }>(db, 'partidas', uid, Number(q.partida) || 0);
    if (p.sobre && p.categoria_id) filtro("(partida_id = ? OR (partida_id IS NULL AND mes = ? AND categoria_id = ? AND tipo = 'gasto' AND en_presupuesto = 1))", p.id, p.mes, p.categoria_id);
    else filtro('partida_id = ?', p.id);
  }
  if (q.buscar) {
    const patron = `%${q.buscar.slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`;
    filtro("(comercio LIKE ? ESCAPE '\\' OR nota LIKE ? ESCAPE '\\')", patron, patron);
  }
  const pagina = Math.max(0, Math.trunc(Number(q.pagina) || 0));
  const sql = donde.join(' AND ');
  // Los totales suman lo que cuenta en el presupuesto; al ver una cuenta, todo lo que pasó por ella.
  const cuenta = q.cuenta ? '1 = 1' : 'en_presupuesto = 1';
  const [filas, total, porDia] = await Promise.all([
    db.todos(`SELECT * FROM movimientos WHERE ${sql} ORDER BY fecha DESC, hora DESC, id DESC LIMIT ? OFFSET ?`, [...args, POR_PAGINA, pagina * POR_PAGINA]),
    db.uno<{ cantidad: number; gasto: number; ingreso: number; aparte: number }>(`SELECT COUNT(*) cantidad, COALESCE(SUM(CASE WHEN tipo = 'gasto' AND ${cuenta} THEN monto_crc END), 0) gasto,
      COALESCE(SUM(CASE WHEN tipo = 'ingreso' AND ${cuenta} THEN monto_crc END), 0) ingreso,
      COALESCE(SUM(CASE WHEN tipo = 'gasto' AND NOT (${cuenta}) THEN monto_crc END), 0) aparte FROM movimientos WHERE ${sql}`, args),
    q.mes ? db.todos(`SELECT fecha, SUM(monto_crc) gasto FROM movimientos WHERE ${sql} AND tipo = 'gasto' AND ${cuenta} GROUP BY 1`, args) : [],
  ]);
  return c.json({ filas, ...total, por_dia: porDia, pagina, paginas: Math.ceil((total?.cantidad ?? 0) / POR_PAGINA) });
});

/** Un movimiento con lo que lo rodea: su línea del presupuesto, su lista y otras veces en el mismo comercio. */
movimientos.get('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const m = await obtener<{ id: number; comercio: string; partida_id: number | null }>(db, 'movimientos', uid, idDe(c));
  const [partida, lista, otras, historial] = await Promise.all([
    m.partida_id ? db.uno('SELECT id, nombre, mes FROM partidas WHERE id = ? AND user_id = ?', [m.partida_id, uid]) : null,
    db.uno('SELECT id, nombre FROM listas WHERE movimiento_id = ? AND user_id = ?', [m.id, uid]),
    m.comercio ? db.todos("SELECT id, fecha, monto, moneda, monto_crc FROM movimientos WHERE user_id = ? AND comercio = ? COLLATE NOCASE AND tipo = 'gasto' AND id <> ? ORDER BY fecha DESC, id DESC LIMIT 8", [uid, m.comercio, m.id]) : [],
    m.comercio ? db.uno("SELECT COUNT(*) veces, COALESCE(SUM(monto_crc), 0) total FROM movimientos WHERE user_id = ? AND comercio = ? COLLATE NOCASE AND tipo = 'gasto'", [uid, m.comercio]) : null,
  ]);
  return c.json({ movimiento: m, partida, lista, otras, historial });
});

const esquema = z.object({
  tipo: z.enum(['gasto', 'ingreso', 'transferencia']), fecha: f.fecha, hora: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/).default(''),
  monto: f.montoPositivo, moneda: f.moneda, cuenta_id: f.ref, cuenta_destino_id: f.ref, ...camposDestino, comercio: f.opcional(120), nota: f.opcional(),
  recordar: z.boolean().default(false),
});

async function preparar(uid: number, d: z.output<typeof esquema>, previo?: Destino) {
  await verificarRefs(db, uid, [['cuentas', d.cuenta_id], ['cuentas', d.cuenta_destino_id], ['categorias', d.categoria_id], ['partidas', d.partida_id]]);
  if (d.tipo === 'transferencia' && d.cuenta_id && d.cuenta_id === d.cuenta_destino_id) throw new ErrorApi(422, 'Elija dos cuentas distintas para la transferencia.');
  const { recordar: _, presupuesto: _p, ...campos } = d;
  return { ...campos, ...await resolverDestino(db, uid, d.tipo, d.fecha, d, previo), cuenta_destino_id: d.tipo === 'transferencia' ? d.cuenta_destino_id : null, monto_crc: await aColones(uid, d.monto, d.moneda, ladoDe(d.tipo)) };
}

movimientos.post('/', async (c) => {
  const uid = c.get('usuario').id;
  const d = await leerCuerpo(c, esquema);
  const datos = await preparar(uid, d);
  const id = await insertar(db, 'movimientos', uid, { ...datos, creado: new Date().toISOString() });
  if (d.recordar && datos.categoria_id) await aprender(db, uid, d.comercio, datos.categoria_id);
  return c.json({ id }, 201);
});

movimientos.put('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const previo = await obtener<Destino & { id: number; origen: string; monto: number; moneda: string; monto_crc: number }>(db, 'movimientos', uid, idDe(c));
  const d = await leerCuerpo(c, esquema);
  if (previo.origen === 'presupuesto' && previo.partida_id && (d.monto !== previo.monto || d.partida_id !== previo.partida_id)) {
    throw new ErrorApi(409, 'Este pago nació en el presupuesto. Deshágalo ahí para cambiar el monto.');
  }
  const datos = await preparar(uid, d, previo);
  // Si no cambió el monto, se respeta el tipo de cambio del día en que se registró.
  if (d.monto === previo.monto && d.moneda === previo.moneda && previo.monto_crc) datos.monto_crc = previo.monto_crc;
  await actualizar(db, 'movimientos', uid, previo.id, datos);
  if (d.recordar && datos.categoria_id) await aprender(db, uid, d.comercio, datos.categoria_id);
  return c.json({ ok: true });
});

/** Cambiar la categoría de varios a la vez. */
movimientos.post('/clasificar', async (c) => {
  const uid = c.get('usuario').id;
  const d = await leerCuerpo(c, z.object({ ids: z.array(z.number().int().positive()).min(1).max(200), categoria_id: f.ref, recordar: z.boolean().default(true) }));
  await verificarRefs(db, uid, [['categorias', d.categoria_id]]);
  await transaccion(async (t) => {
    for (const id of d.ids) {
      const m = await obtener<{ comercio: string }>(t, 'movimientos', uid, id);
      await t.correr('UPDATE movimientos SET categoria_id = COALESCE(?, categoria_id) WHERE id = ? AND user_id = ?', [d.categoria_id, id, uid]);
      if (d.recordar && d.categoria_id) await aprender(t, uid, m.comercio, d.categoria_id);
    }
  });
  return c.json({ ok: true });
});

movimientos.delete('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const id = idDe(c);
  await transaccion(async (t) => {
    const m = await obtener<{ partida_id: number | null; origen: string }>(t, 'movimientos', uid, id);
    await quitarPagosDeMovimientos(t, uid, [id]);
    await t.correr('DELETE FROM movimientos WHERE id = ? AND user_id = ?', [id, uid]);
    if (m.partida_id && m.origen === 'presupuesto') await t.correr('UPDATE partidas SET hecho = 0 WHERE id = ? AND user_id = ?', [m.partida_id, uid]);
  });
  return c.json({ ok: true });
});
