import { Hono } from 'hono';
import { z } from 'zod';
import { mesDe } from '../../shared/fechas.ts';
import * as f from '../campos.ts';
import { actualizar, insertar, obtener, verificarRefs } from '../crud.ts';
import { db, transaccion } from '../db.ts';
import { ErrorApi, idDe, leerCuerpo } from '../errores.ts';
import { listarAhorros, type AhorroMovimiento } from '../mes.ts';
import { calendario, pagoDe } from '../pago.ts';
import type { Entorno } from '../seguridad.ts';

/* ---------- Ahorros con meta y calendario ---------- */
export const ahorros = new Hono<Entorno>();
const esquemaAhorro = z.object({
  nombre: f.texto(), meta: f.monto, inicial: f.monto.default(0), cuota: f.monto, frecuencia: z.enum(['mensual', 'quincenal', 'bisemanal', 'semanal']),
  dia1: f.dia, dia2: f.dia, inicio: f.fecha, fin: f.fecha, color: f.color, activo: f.si, nota: f.opcional(),
}).refine((d) => d.fin >= d.inicio, { path: ['fin'], message: 'no puede ser anterior al inicio' })
  .refine((d) => d.frecuencia !== 'quincenal' || (d.dia1 <= 15 && d.dia2 > 15), { path: ['dia1'], message: 'el primer aporte va del 1 al 15 y el segundo del 16 al 31' })
  .transform(({ frecuencia, ...d }) => ({ ...d, frecuencia: frecuencia === 'bisemanal' ? 'semanal' : frecuencia, semanas: frecuencia === 'bisemanal' ? 2 : 1 }));

ahorros.get('/', async (c) => c.json(await listarAhorros(db, c.get('usuario').id)));
ahorros.post('/', async (c) => c.json({ id: await insertar(db, 'ahorros', c.get('usuario').id, await leerCuerpo(c, esquemaAhorro)) }, 201));
ahorros.put('/:id', async (c) => { await actualizar(db, 'ahorros', c.get('usuario').id, idDe(c), await leerCuerpo(c, esquemaAhorro)); return c.json({ ok: true }); });
ahorros.delete('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const id = idDe(c);
  if (await db.uno('SELECT 1 x FROM ahorro_movimientos WHERE user_id = ? AND ahorro_id = ? LIMIT 1', [uid, id])) {
    throw new ErrorApi(409, 'Este ahorro tiene depósitos. Desactívelo para conservar el historial.');
  }
  await transaccion(async (t) => {
    await t.correr("DELETE FROM partidas WHERE user_id = ? AND tipo = 'ahorro' AND ref_id = ?", [uid, id]);
    await t.correr('DELETE FROM ahorros WHERE user_id = ? AND id = ?', [uid, id]);
  });
  return c.json({ ok: true });
});
/** Monto positivo = depósito, negativo = retiro. Con fecha_cuota paga esa cuota del calendario. */
ahorros.post('/:id/movimientos', async (c) => {
  const uid = c.get('usuario').id;
  const id = idDe(c);
  const d = await leerCuerpo(c, z.object({ fecha: f.fecha, monto: f.montoConSigno, fecha_cuota: f.fecha.nullable().default(null), nota: f.opcional() }));
  await transaccion(async (t) => {
    const a = (await listarAhorros(t, uid)).find((x) => x.id === id);
    if (!a) throw new ErrorApi(404, 'No se encontró el ahorro.');
    if (d.monto < 0 && a.saldo + d.monto < 0) throw new ErrorApi(422, 'No puede retirar más de lo ahorrado.');
    let partida: { id: number } | null = null;
    if (d.fecha_cuota) {
      const cuota = a.cuotas.find((q) => q.fecha === d.fecha_cuota);
      if (!cuota || d.monto < 0) throw new ErrorApi(422, 'Esa cuota no existe en el calendario.');
      if (d.monto > cuota.planeado - cuota.pagado) throw new ErrorApi(422, 'El monto supera lo que falta de esa cuota.');
      // Si el plan del mes tiene esa cuota, queda pagada también ahí.
      if (mesDe(d.fecha) === cuota.mes) {
        const { deLinea, deFecha } = calendario(cuota.mes, await pagoDe(t, uid));
        partida = (await t.todos<{ id: number; quincena: number; dia: number }>("SELECT id, quincena, dia FROM partidas WHERE user_id = ? AND mes = ? AND tipo = 'ahorro' AND ref_id = ?", [uid, cuota.mes, id]))
          .find((p) => deLinea(p) === deFecha(cuota.fecha)) ?? null;
      }
    }
    await insertar(t, 'ahorro_movimientos', uid, { ahorro_id: id, ...d, partida_id: partida?.id ?? null });
  });
  return c.json({ ok: true }, 201);
});
ahorros.delete('/movimientos/:id', async (c) => {
  const uid = c.get('usuario').id;
  await transaccion(async (t) => {
    const m = await obtener<AhorroMovimiento>(t, 'ahorro_movimientos', uid, idDe(c));
    await t.correr('DELETE FROM ahorro_movimientos WHERE id = ? AND user_id = ?', [m.id, uid]);
    if (m.partida_id) await t.correr('UPDATE partidas SET hecho = 0 WHERE id = ? AND user_id = ?', [m.partida_id, uid]);
  });
  return c.json({ ok: true });
});

/* ---------- Dinero guardado (fondos libres, en cualquier moneda) ---------- */
export const fondos = new Hono<Entorno>();
const esquemaFondo = z.object({ nombre: f.texto(), lugar: f.opcional(80), moneda: f.moneda, color: f.color, activo: f.si, nota: f.opcional() });
interface FondoMov { id: number; fondo_id: number; fecha: string; monto: number; categoria_id: number | null; nota: string }

fondos.get('/', async (c) => {
  const uid = c.get('usuario').id;
  const movs = await db.todos<FondoMov>('SELECT * FROM fondo_movimientos WHERE user_id = ? ORDER BY fecha DESC, id DESC', [uid]);
  return c.json((await db.todos<{ id: number }>('SELECT * FROM fondos WHERE user_id = ? ORDER BY activo DESC, nombre COLLATE NOCASE', [uid])).map((x) => {
    const movimientos = movs.filter((m) => m.fondo_id === x.id);
    return { ...x, movimientos, saldo: movimientos.reduce((t, m) => t + m.monto, 0) };
  }));
});
fondos.post('/', async (c) => {
  const uid = c.get('usuario').id;
  const { inicial, fecha, ...d } = await leerCuerpo(c, esquemaFondo.extend({ inicial: f.monto.default(0), fecha: f.fecha }));
  const id = await transaccion(async (t) => {
    const nuevo = await insertar(t, 'fondos', uid, d);
    if (inicial) await insertar(t, 'fondo_movimientos', uid, { fondo_id: nuevo, fecha, monto: inicial, nota: 'Saldo inicial' });
    return nuevo;
  });
  return c.json({ id }, 201);
});
fondos.put('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const previo = await obtener<{ id: number; moneda: string }>(db, 'fondos', uid, idDe(c));
  const d = await leerCuerpo(c, esquemaFondo);
  if (d.moneda !== previo.moneda && await db.uno('SELECT 1 x FROM fondo_movimientos WHERE fondo_id = ? AND user_id = ? LIMIT 1', [previo.id, uid])) {
    throw new ErrorApi(409, 'No se puede cambiar la moneda de un fondo con movimientos.');
  }
  await actualizar(db, 'fondos', uid, previo.id, d);
  return c.json({ ok: true });
});
fondos.delete('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const x = await obtener<{ id: number }>(db, 'fondos', uid, idDe(c));
  await transaccion(async (t) => {
    await t.correr('DELETE FROM fondo_movimientos WHERE fondo_id = ? AND user_id = ?', [x.id, uid]);
    await t.correr('DELETE FROM fondos WHERE id = ? AND user_id = ?', [x.id, uid]);
  });
  return c.json({ ok: true });
});
fondos.post('/:id/movimientos', async (c) => {
  const uid = c.get('usuario').id;
  const d = await leerCuerpo(c, z.object({ fecha: f.fecha, monto: f.montoConSigno, categoria_id: f.ref, nota: f.opcional() }));
  const id = idDe(c);
  await transaccion(async (t) => {
    await obtener(t, 'fondos', uid, id);
    await verificarRefs(t, uid, [['categorias', d.categoria_id]]);
    const saldo = (await t.uno<{ s: number }>('SELECT COALESCE(SUM(monto), 0) s FROM fondo_movimientos WHERE fondo_id = ? AND user_id = ?', [id, uid]))!.s;
    if (saldo + d.monto < 0) throw new ErrorApi(422, 'No puede sacar más de lo que hay en el fondo.');
    await insertar(t, 'fondo_movimientos', uid, { fondo_id: id, ...d });
  });
  return c.json({ ok: true }, 201);
});
fondos.delete('/movimientos/:id', async (c) => {
  const uid = c.get('usuario').id;
  await transaccion(async (t) => {
    const m = await obtener<FondoMov>(t, 'fondo_movimientos', uid, idDe(c));
    const saldo = (await t.uno<{ s: number }>('SELECT COALESCE(SUM(monto), 0) s FROM fondo_movimientos WHERE fondo_id = ? AND user_id = ?', [m.fondo_id, uid]))!.s;
    if (saldo - m.monto < 0) throw new ErrorApi(409, 'Sin esa entrada el fondo quedaría en negativo.');
    await t.correr('DELETE FROM fondo_movimientos WHERE id = ? AND user_id = ?', [m.id, uid]);
  });
  return c.json({ ok: true });
});
