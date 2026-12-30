import { Hono } from 'hono';
import { z } from 'zod';
import { mismoArticulo, SECCIONES, seccionDe, UNIDADES } from '../../shared/compras.ts';
import { hoy, mesDe, sumarDias } from '../../shared/fechas.ts';
import * as f from '../campos.ts';
import { aprender } from '../comercios.ts';
import { camposDestino, resolverDestino } from '../destino.ts';
import { actualizar, insertar, obtener, verificarRefs } from '../crud.ts';
import { db, transaccion, type Consultas } from '../db.ts';
import { ErrorApi, idDe, leerCuerpo } from '../errores.ts';
import { cargarMes, type FilaPartida } from '../mes.ts';
import { montosDe } from '../cuentas.ts';
import { aprobarCompra, compraPendiente } from './wallet.ts';
import type { Entorno } from '../seguridad.ts';
import { exigirAbierto } from './meses.ts';

/** Listas de compras: se arman antes, se marcan en la tienda y al pagar quedan como un gasto del presupuesto o uno extra. */
export const listas = new Hono<Entorno>();

interface FilaLista {
  id: number; nombre: string; partida_id: number | null; categoria_id: number | null;
  mes: string; periodo: string; lugar: string; creada: string; cerrada: string; total: number; movimiento_id: number | null; propio: number;
}
const TOTAL = 'COALESCE(a.costo, CAST(ROUND(a.cantidad * a.precio) AS INTEGER))';
const RESUMEN = `SELECT l.*, COUNT(a.id) articulos, COALESCE(SUM(a.en_canasto), 0) echados,
  COALESCE(SUM(${TOTAL}), 0) estimado, COALESCE(SUM(CASE WHEN a.en_canasto = 1 THEN ${TOTAL} END), 0) canasto
  FROM listas l LEFT JOIN lista_articulos a ON a.lista_id = l.id`;

/** Lugares que ya escribió, para sugerirlos. */
const lugaresDe = async (uid: number) => (await db.todos<{ lugar: string }>(
  "SELECT lugar FROM (SELECT lugar FROM listas WHERE user_id = ? UNION SELECT lugar FROM lista_articulos WHERE user_id = ?) WHERE lugar <> '' ORDER BY lugar COLLATE NOCASE LIMIT 100", [uid, uid])).map((x) => x.lugar);
async function abierta(q: Consultas, uid: number, id: number): Promise<FilaLista> {
  const l = await obtener<FilaLista>(q, 'listas', uid, id);
  if (l.cerrada) throw new ErrorApi(409, 'Esta lista ya se compró. Ábrala de nuevo para cambiarla.');
  return l;
}

listas.get('/', async (c) => c.json(await db.todos(
  `${RESUMEN} WHERE l.user_id = ? GROUP BY l.id ORDER BY l.cerrada <> '', l.cerrada DESC, l.id DESC LIMIT 300`, [c.get('usuario').id])));

/** Cuánto se gastó en cada lugar durante el mes. Un artículo con su propio lugar cuenta ahí; lo demás, en el de la lista. */
listas.get('/lugares', async (c) => {
  const uid = c.get('usuario').id;
  const mes = f.mes.parse(c.req.query('mes'));
  const [compras, aparte, usados] = await Promise.all([
    db.todos<{ id: number; lugar: string; total: number }>("SELECT id, lugar, total FROM listas WHERE user_id = ? AND periodo = ? AND cerrada <> ''", [uid, mes]),
    db.todos<{ lista_id: number; lugar: string; total: number }>(`SELECT a.lista_id, a.lugar, SUM(${TOTAL}) total FROM lista_articulos a JOIN listas l ON l.id = a.lista_id
      WHERE a.user_id = ? AND l.periodo = ? AND l.cerrada <> '' AND a.en_canasto = 1 AND a.lugar <> '' AND a.lugar <> l.lugar GROUP BY 1, 2`, [uid, mes]),
    lugaresDe(uid),
  ]);
  const suma = new Map<string, number>();
  const sumar = (lugar: string, total: number) => { if (total > 0) suma.set(lugar, (suma.get(lugar) ?? 0) + total); };
  for (const l of compras) sumar(l.lugar, l.total - aparte.filter((a) => a.lista_id === l.id).reduce((t, a) => t + a.total, 0));
  for (const a of aparte) sumar(a.lugar, a.total);
  return c.json({ lugares: [...suma].map(([lugar, total]) => ({ lugar, total })).sort((a, b) => b.total - a.total), usados });
});

listas.get('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const id = idDe(c);
  const [lista, articulos, conocidos, lugares, precios, frecuentes] = await Promise.all([
    db.uno<FilaLista>(`${RESUMEN} WHERE l.user_id = ? AND l.id = ? GROUP BY l.id`, [uid, id]),
    db.todos('SELECT id, nombre, cantidad, precio, costo, en_canasto, lugar, seccion, unidad, nota FROM lista_articulos WHERE user_id = ? AND lista_id = ? ORDER BY id', [uid, id]),
    // Último precio de cada artículo y dónde se compró, para sugerirlo al volver a comprarlo.
    db.todos(`SELECT a.nombre, a.precio, a.unidad, a.seccion, CASE WHEN a.lugar <> '' THEN a.lugar ELSE l.lugar END lugar, l.cerrada fecha FROM lista_articulos a JOIN listas l ON l.id = a.lista_id
      WHERE a.id IN (SELECT MAX(id) FROM lista_articulos WHERE user_id = ? AND precio > 0 AND en_canasto = 1 AND lista_id <> ? GROUP BY lower(nombre)) ORDER BY a.nombre COLLATE NOCASE LIMIT 500`, [uid, id]),
    lugaresDe(uid),
    // El último precio en cada lugar, para decir dónde sale más barato. Uno de hace más de medio año ya no orienta.
    db.todos(`SELECT a.nombre, a.unidad, CASE WHEN a.lugar <> '' THEN a.lugar ELSE l.lugar END lugar, a.precio, MAX(l.cerrada) fecha FROM lista_articulos a JOIN listas l ON l.id = a.lista_id
      WHERE a.user_id = ? AND a.precio > 0 AND a.en_canasto = 1 AND l.cerrada >= ? AND a.lista_id <> ? AND (a.lugar <> '' OR l.lugar <> '') GROUP BY lower(a.nombre), a.unidad, lower(CASE WHEN a.lugar <> '' THEN a.lugar ELSE l.lugar END) LIMIT 1000`, [uid, sumarDias(hoy(), -180), id]),
    // Lo que compra seguido: en dos listas o más de los últimos cuatro meses.
    db.todos(`SELECT a.nombre, a.unidad, COUNT(DISTINCT a.lista_id) veces, MAX(l.cerrada) ultima, MAX(a.id) x FROM lista_articulos a JOIN listas l ON l.id = a.lista_id
      WHERE a.user_id = ? AND a.en_canasto = 1 AND l.cerrada >= ? AND a.lista_id <> ? GROUP BY lower(a.nombre) HAVING veces >= 2 ORDER BY veces DESC, ultima DESC LIMIT 40`, [uid, sumarDias(hoy(), -120), id]),
  ]);
  if (!lista) throw new ErrorApi(404, 'No se encontró la lista.');
  const fila = lista.partida_id ? await db.uno<{ mes: string }>('SELECT mes FROM partidas WHERE id = ? AND user_id = ?', [lista.partida_id, uid]) : null;
  const partida = fila ? (await cargarMes(uid, fila.mes)).partidas.find((p) => p.id === lista.partida_id) : null;
  return c.json({ lista, articulos: (articulos as { nombre: string; seccion: string }[]).map((a) => ({ ...a, seccion: a.seccion || seccionDe(a.nombre) })), conocidos, lugares, precios, frecuentes, partida: partida && fila ? { mes: fila.mes, nombre: partida.nombre, planeado: partida.planeado, real: partida.real } : null });
});

const datosLista = z.object({ nombre: f.texto(80), lugar: f.opcional(80), periodo: f.mes.nullable().default(null), ...camposDestino, en_presupuesto: f.si.default(0) });
/** La lista puede ir a una línea del presupuesto de un mes, ser un gasto extra de ese mes o no asignarse a ninguno. */
async function prepararLista(uid: number, d: z.output<typeof datosLista>) {
  await verificarRefs(db, uid, [['partidas', d.partida_id], ['categorias', d.categoria_id]]);
  const { partida_id, categoria_id, mes, en_presupuesto } = await resolverDestino(db, uid, 'gasto', hoy(), { ...d, en_presupuesto: d.en_presupuesto || d.partida_id || d.presupuesto ? 1 : 0 });
  return { nombre: d.nombre, lugar: d.lugar, partida_id, categoria_id: partida_id ? null : categoria_id, mes: en_presupuesto ? mes : '', periodo: en_presupuesto ? mes : d.periodo ?? mesDe(hoy()) };
}
listas.post('/', async (c) => {
  const uid = c.get('usuario').id;
  const datos = await prepararLista(uid, await leerCuerpo(c, datosLista));
  return c.json({ id: await insertar(db, 'listas', uid, { ...datos, creada: hoy() }) }, 201);
});
listas.put('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const l = await abierta(db, uid, idDe(c));
  await actualizar(db, 'listas', uid, l.id, await prepararLista(uid, await leerCuerpo(c, datosLista)));
  return c.json({ ok: true });
});
/** Dónde se compró se puede anotar o corregir también después de pagar. */
const datosLugar = z.strictObject({ lugar: f.opcional(80) });
listas.patch('/:id', async (c) => { await actualizar(db, 'listas', c.get('usuario').id, idDe(c), await leerCuerpo(c, datosLugar)); return c.json({ ok: true }); });
listas.patch('/:id/articulos/:articulo', async (c) => {
  const d = await leerCuerpo(c, datosLugar);
  const r = await db.correr('UPDATE lista_articulos SET lugar = ? WHERE id = ? AND lista_id = ? AND user_id = ?', [d.lugar, idDe(c, 'articulo'), idDe(c), c.get('usuario').id]);
  if (!r.filas) throw new ErrorApi(404, 'No se encontró el artículo.');
  return c.json({ ok: true });
});
/** Borra la lista y sus artículos. El gasto que ya se registró se conserva. */
listas.delete('/:id', async (c) => {
  const r = await db.correr('DELETE FROM listas WHERE id = ? AND user_id = ?', [idDe(c), c.get('usuario').id]);
  if (!r.filas) throw new ErrorApi(404, 'No se encontró la lista.');
  return c.json({ ok: true });
});

const datosArticulo = z.object({ nombre: f.texto(80), cantidad: z.number().positive('debe ser mayor que cero').max(100_000).default(1), precio: f.monto.default(0), costo: f.monto.nullable().default(null), en_canasto: f.si.default(0), lugar: f.opcional(80), seccion: z.enum(['', ...SECCIONES]).default(''), unidad: z.enum(UNIDADES).default(''), nota: f.opcional(120) });

interface Pedido { nombre: string; cantidad: number; unidad: string; precio?: number }
/** Agrega sin repetir: si ya está por comprar, suma la cantidad. El precio y el pasillo salen de la última vez. */
async function agregarVarios(t: Consultas, uid: number, lista: number, pedidos: Pedido[]): Promise<{ agregados: number; sumados: number }> {
  await abierta(t, uid, lista);
  const hay = await t.todos<{ id: number; nombre: string; unidad: string; en_canasto: number }>('SELECT id, nombre, unidad, en_canasto FROM lista_articulos WHERE lista_id = ? AND user_id = ?', [lista, uid]);
  const antes = await t.todos<{ nombre: string; precio: number; unidad: string; seccion: string }>('SELECT nombre, precio, unidad, seccion FROM lista_articulos WHERE id IN (SELECT MAX(id) FROM lista_articulos WHERE user_id = ? AND precio > 0 GROUP BY lower(nombre), unidad)', [uid]);
  let sumados = 0;
  const nuevos: (Pedido & { seccion: string })[] = [];
  for (const p of pedidos) {
    const ya = hay.find((a) => !a.en_canasto && a.unidad === p.unidad && mismoArticulo(a.nombre, p.nombre));
    const otro = nuevos.find((a) => a.unidad === p.unidad && mismoArticulo(a.nombre, p.nombre));
    if (ya) { await t.correr('UPDATE lista_articulos SET cantidad = cantidad + ?, costo = NULL WHERE id = ? AND user_id = ?', [p.cantidad, ya.id, uid]); sumados += 1; }
    else if (otro) { otro.cantidad += p.cantidad; sumados += 1; }
    else {
      const x = antes.find((a) => mismoArticulo(a.nombre, p.nombre) && a.unidad === p.unidad);
      nuevos.push({ ...p, precio: x?.precio ?? 0, seccion: x?.seccion ?? '' });
    }
  }
  if (hay.length + nuevos.length > 300) throw new ErrorApi(409, 'La lista llegó a 300 artículos. Cree otra.');
  if (nuevos.length) await t.correr(`INSERT INTO lista_articulos (user_id, lista_id, nombre, cantidad, unidad, precio, seccion) VALUES ${nuevos.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ')}`, nuevos.flatMap((p) => [uid, lista, p.nombre, p.cantidad, p.unidad, p.precio ?? 0, p.seccion]));
  return { agregados: nuevos.length, sumados };
}
const datosVarios = z.object({ articulos: z.array(datosArticulo.pick({ nombre: true, cantidad: true, unidad: true })).min(1).max(100) });
listas.post('/:id/varios', async (c) => {
  const uid = c.get('usuario').id;
  const d = await leerCuerpo(c, datosVarios);
  return c.json(await transaccion((t) => agregarVarios(t, uid, idDe(c), d.articulos)), 201);
});
listas.post('/:id/articulos', async (c) => {
  const uid = c.get('usuario').id;
  const l = await abierta(db, uid, idDe(c));
  const d = await leerCuerpo(c, datosArticulo);
  const n = await db.uno<{ n: number }>('SELECT COUNT(*) n FROM lista_articulos WHERE lista_id = ?', [l.id]);
  if ((n?.n ?? 0) >= 300) throw new ErrorApi(409, 'La lista llegó a 300 artículos. Cree otra.');
  return c.json({ id: await insertar(db, 'lista_articulos', uid, { lista_id: l.id, ...d }) }, 201);
});
async function articuloDe(uid: number, lista: number, id: number): Promise<number> {
  await abierta(db, uid, lista);
  const a = await obtener<{ id: number; lista_id: number }>(db, 'lista_articulos', uid, id);
  if (a.lista_id !== lista) throw new ErrorApi(404, 'No se encontró el artículo.');
  return a.id;
}
listas.put('/:id/articulos/:articulo', async (c) => {
  const uid = c.get('usuario').id;
  const id = await articuloDe(uid, idDe(c), idDe(c, 'articulo'));
  await actualizar(db, 'lista_articulos', uid, id, await leerCuerpo(c, datosArticulo));
  return c.json({ ok: true });
});
listas.delete('/:id/articulos/:articulo', async (c) => {
  const uid = c.get('usuario').id;
  const id = await articuloDe(uid, idDe(c), idDe(c, 'articulo'));
  await db.correr('DELETE FROM lista_articulos WHERE id = ? AND user_id = ?', [id, uid]);
  return c.json({ ok: true });
});

async function copiar(t: Consultas, uid: number, l: FilaLista, soloPendientes: boolean): Promise<number> {
  const id = await insertar(t, 'listas', uid, { nombre: l.nombre, lugar: soloPendientes ? '' : l.lugar, partida_id: l.partida_id, categoria_id: l.categoria_id, mes: l.mes, periodo: soloPendientes ? l.periodo : l.mes || mesDe(hoy()), creada: hoy() });
  await t.correr(`INSERT INTO lista_articulos (user_id, lista_id, nombre, cantidad, precio, seccion, unidad, nota)
    SELECT user_id, ?, nombre, cantidad, precio, seccion, unidad, nota FROM lista_articulos WHERE lista_id = ? AND user_id = ?${soloPendientes ? ' AND en_canasto = 0' : ''} ORDER BY id`, [id, l.id, uid]);
  return id;
}
listas.post('/:id/copiar', async (c) => {
  const uid = c.get('usuario').id;
  const l = await obtener<FilaLista>(db, 'listas', uid, idDe(c));
  return c.json({ id: await transaccion((t) => copiar(t, uid, l, false)) }, 201);
});

/** Terminar la compra: crea el gasto, o usa el que ya llegó desde Wallet, y lo asigna. */
listas.post('/:id/pagar', async (c) => {
  const uid = c.get('usuario').id;
  const id = idDe(c);
  const d = await leerCuerpo(c, z.object({
    movimiento_id: f.ref, wallet_id: f.ref, monto: f.monto.default(0), fecha: f.fecha, cuenta_id: f.ref, comercio: f.opcional(120),
    ...camposDestino, completo: f.si.default(0), pasar_pendientes: z.boolean().default(false),
  }));
  await verificarRefs(db, uid, [['cuentas', d.cuenta_id], ['categorias', d.categoria_id]]);
  const compra = d.wallet_id ? await compraPendiente(db, uid, d.wallet_id) : null;
  const montos = await montosDe(uid, compra ?? { tipo: 'gasto', monto: d.monto, moneda: 'CRC', cuenta_id: d.monto ? d.cuenta_id : null });
  const pendientes = await transaccion(async (t) => {
    const l = await abierta(t, uid, id);
    const asignar = await resolverDestino(t, uid, 'gasto', d.fecha, d);
    if (asignar.partida_id && d.completo) await t.correr('UPDATE partidas SET hecho = 1 WHERE id = ? AND user_id = ? AND sobre = 0', [asignar.partida_id, uid]);
    let movimiento: number;
    let total = d.monto;
    let lugar = d.comercio || l.lugar;
    if (d.wallet_id) {
      const w = await compraPendiente(t, uid, d.wallet_id);
      if (w.tipo !== 'gasto') throw new ErrorApi(422, 'Esa compra es una devolución. Elija otra.');
      movimiento = await aprobarCompra(t, uid, w, montos, { ...asignar, nota: `Lista: ${l.nombre}` });
      if (asignar.categoria_id) await aprender(t, uid, w.comercio, asignar.categoria_id);
      total = montos.monto_crc;
      lugar ||= w.comercio;
    } else if (d.movimiento_id) {
      const m = await obtener<{ id: number; tipo: string; origen: string; monto_crc: number; categoria_id: number | null; comercio: string }>(t, 'movimientos', uid, d.movimiento_id);
      if (m.tipo !== 'gasto' || m.origen === 'presupuesto') throw new ErrorApi(422, 'Ese movimiento no se puede usar para esta compra.');
      if (await t.uno('SELECT 1 x FROM listas WHERE movimiento_id = ? AND user_id = ?', [m.id, uid])) throw new ErrorApi(409, 'Ese movimiento ya pertenece a otra lista.');
      await actualizar(t, 'movimientos', uid, m.id, { ...asignar, categoria_id: asignar.categoria_id ?? m.categoria_id });
      if (asignar.categoria_id) await aprender(t, uid, m.comercio, asignar.categoria_id);
      movimiento = m.id;
      total = m.monto_crc;
      lugar ||= m.comercio;
    } else {
      if (!d.monto) throw new ErrorApi(422, 'Escriba cuánto pagó.');
      movimiento = await insertar(t, 'movimientos', uid, {
        tipo: 'gasto', fecha: d.fecha, ...asignar, monto: d.monto, ...montos, cuenta_id: d.cuenta_id,
        comercio: d.comercio || l.nombre, nota: d.comercio ? `Lista: ${l.nombre}` : '', creado: new Date().toISOString(),
      });
    }
    await actualizar(t, 'listas', uid, l.id, { cerrada: d.fecha, total, lugar, periodo: asignar.en_presupuesto ? asignar.mes : l.periodo, movimiento_id: movimiento, propio: d.movimiento_id || d.wallet_id ? 0 : 1, partida_id: asignar.partida_id, categoria_id: asignar.partida_id ? null : asignar.categoria_id, mes: asignar.en_presupuesto ? asignar.mes : '' });
    if (!d.pasar_pendientes || !await t.uno('SELECT 1 x FROM lista_articulos WHERE lista_id = ? AND en_canasto = 0', [l.id])) return null;
    const nueva = await copiar(t, uid, l, true);
    await t.correr('DELETE FROM lista_articulos WHERE lista_id = ? AND user_id = ? AND en_canasto = 0', [l.id, uid]);
    return nueva;
  });
  return c.json({ ok: true, pendientes });
});

/** Abrir de nuevo: quita el gasto que creó la lista; si era uno de Wallet, solo lo suelta. */
listas.post('/:id/abrir', async (c) => {
  const uid = c.get('usuario').id;
  await transaccion(async (t) => {
    const l = await obtener<FilaLista>(t, 'listas', uid, idDe(c));
    if (l.movimiento_id) {
      const m = await obtener<{ mes: string; partida_id: number | null }>(t, 'movimientos', uid, l.movimiento_id);
      if (m.partida_id) {
        await exigirAbierto(t, uid, m.mes);
        await t.correr('UPDATE partidas SET hecho = 0 WHERE id = ? AND user_id = ?', [m.partida_id, uid]);
      }
      if (l.propio) await t.correr('DELETE FROM movimientos WHERE id = ? AND user_id = ?', [l.movimiento_id, uid]);
      else await t.correr('UPDATE movimientos SET partida_id = NULL WHERE id = ? AND user_id = ?', [l.movimiento_id, uid]);
    }
    await actualizar(t, 'listas', uid, l.id, { cerrada: '', total: 0, movimiento_id: null, propio: 0 });
  });
  return c.json({ ok: true });
});
