import { Hono } from 'hono';
import { z } from 'zod';
import { hoy, mesDe } from '../../shared/fechas.ts';
import { periodosDe } from '../../shared/periodos.ts';
import * as f from '../campos.ts';
import { actualizar, insertar, obtener, verificarRefs } from '../crud.ts';
import { db, transaccion, type Consultas } from '../db.ts';
import { montosDe } from '../cuentas.ts';
import { ErrorApi, idDe, leerCuerpo } from '../errores.ts';
import { cambiarEnPresupuestos, cargarMes, ligarSueltos, listarAhorros, llevarALosSiguientes, traerCatalogo, type FilaPartida } from '../mes.ts';
import { calendario, pagoDe } from '../pago.ts';
import type { Entorno } from '../seguridad.ts';
import { pagarDeuda, quitarPagosDeMovimientos } from './deudas.ts';

export const meses = new Hono<Entorno>();
export const partidas = new Hono<Entorno>();

export function mesParam(valor: string | undefined): string {
  const r = f.mes.safeParse(valor);
  if (!r.success) throw new ErrorApi(404, 'El mes no es válido.');
  return r.data;
}
export async function exigirAbierto(q: Consultas, uid: number, mes: string): Promise<void> {
  const m = await q.uno<{ cerrado: number }>('SELECT cerrado FROM meses WHERE user_id = ? AND mes = ?', [uid, mes]);
  if (!m) throw new ErrorApi(404, 'Ese mes todavía no tiene presupuesto.');
  if (m.cerrado) throw new ErrorApi(409, 'El mes está cerrado. Ábralo de nuevo para cambiarlo.');
}

/** Todos los presupuestos que existen, del más reciente al más antiguo. */
meses.get('/', async (c) => {
  const uid = c.get('usuario').id;
  const lista = await db.todos<{ mes: string }>('SELECT mes FROM meses WHERE user_id = ? ORDER BY mes DESC LIMIT 120', [uid]);
  return c.json(await Promise.all(lista.map(async ({ mes }) => {
    const { cerrado, resumen: { plan, real, al_cierre } } = await cargarMes(uid, mes);
    return { mes, cerrado, plan, real, al_cierre };
  })));
});

/** Presupuestos a los que todavía se puede asignar un gasto o ingreso, con sus líneas. `incluir` trae además un mes cerrado. */
meses.get('/destinos', async (c) => {
  const uid = c.get('usuario').id;
  const incluir = c.req.query('incluir') ? mesParam(c.req.query('incluir')) : '';
  const abiertos = (await db.todos<{ mes: string }>('SELECT mes FROM meses WHERE user_id = ? AND (cerrado = 0 OR mes = ?) ORDER BY mes DESC LIMIT 14', [uid, incluir])).map((m) => m.mes);
  const actual = mesDe(hoy());
  // Sin presupuesto creado, el mes en curso igual puede llevar sus gastos.
  if (!abiertos.includes(actual) && !await db.uno('SELECT 1 x FROM meses WHERE user_id = ? AND mes = ?', [uid, actual])) abiertos.push(actual);
  if (incluir && !abiertos.includes(incluir)) abiertos.push(incluir);
  const datos = await Promise.all(abiertos.sort().map((m) => cargarMes(uid, m)));
  return c.json(datos.map(({ mes, existe, cerrado, partidas: lineas }) => ({ mes, existe, cerrado, partidas: lineas.filter((p) => p.tipo === 'gasto' || p.tipo === 'ingreso') })));
});

meses.get('/:mes', async (c) => c.json(await cargarMes(c.get('usuario').id, mesParam(c.req.param('mes')))));

meses.post('/', async (c) => {
  const uid = c.get('usuario').id;
  const { mes, copiar_de: origen, vacio, inicial, reemplazar } = await leerCuerpo(c, z.object({
    mes: f.mes, copiar_de: f.mes.nullable().default(null), vacio: z.boolean().default(false), inicial: f.monto.default(0), reemplazar: z.boolean().default(false),
  }));
  if (origen === mes) throw new ErrorApi(422, 'Elija otro mes para copiar.');
  await transaccion(async (t) => {
    if (reemplazar) { await exigirAbierto(t, uid, mes); await borrarMes(t, uid, mes); }
    if (origen && !await t.uno('SELECT 1 x FROM meses WHERE user_id = ? AND mes = ?', [uid, origen])) throw new ErrorApi(422, 'El mes que quiere copiar no tiene presupuesto.');
    const r = await t.correr('INSERT INTO meses (user_id, mes, inicial) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [uid, mes, inicial]);
    if (!r.filas) throw new ErrorApi(409, 'Ese mes ya tiene presupuesto.');
    if (vacio) return;
    // Copiar otro mes: mismas partidas y montos, sin lo registrado. Los ahorros, lo que se repite en cada pago y lo que no es mensual salen de su calendario.
    if (origen) await t.correr(`INSERT INTO partidas (user_id, mes, tipo, ref_id, sobre, nombre, categoria_id, planeado, quincena, dia, empresa_id)
      SELECT user_id, ?, tipo, ref_id, sobre, nombre, categoria_id, planeado, quincena, dia, empresa_id FROM partidas
      WHERE user_id = ? AND mes = ? AND tipo <> 'ahorro' AND extra = 0
        AND NOT (tipo = 'ingreso' AND COALESCE(ref_id, 0) IN (SELECT id FROM ingresos WHERE user_id = ? AND cada_pago = 1 AND activo = 1))
        AND NOT (tipo = 'gasto' AND COALESCE(ref_id, 0) IN (SELECT id FROM gastos_fijos WHERE user_id = ? AND ((cada_pago = 1 AND activo = 1) OR cada_meses > 1)))`, [mes, uid, origen, uid, uid]);
    await traerCatalogo(t, uid, mes);
    await ligarSueltos(t, uid, mes);
  });
  return c.json({ ok: true }, 201);
});

meses.patch('/:mes', async (c) => {
  const uid = c.get('usuario').id;
  const mes = mesParam(c.req.param('mes'));
  const d = await leerCuerpo(c, z.object({ cerrado: f.si.optional(), nota: f.opcional(2000).optional(), inicial: f.monto.optional() }));
  if (d.cerrado !== undefined) await db.correr('UPDATE meses SET cerrado = ? WHERE user_id = ? AND mes = ?', [d.cerrado, uid, mes]);
  if (d.inicial !== undefined) {
    await exigirAbierto(db, uid, mes);
    await db.correr('UPDATE meses SET inicial = ? WHERE user_id = ? AND mes = ?', [d.inicial, uid, mes]);
  }
  if (d.nota !== undefined) await db.correr('UPDATE meses SET nota = ? WHERE user_id = ? AND mes = ?', [d.nota, uid, mes]);
  return c.json({ ok: true });
});

meses.post('/:mes/catalogo', async (c) => {
  const uid = c.get('usuario').id;
  const mes = mesParam(c.req.param('mes'));
  const cantidad = await transaccion(async (t) => { await exigirAbierto(t, uid, mes); return traerCatalogo(t, uid, mes); });
  return c.json({ cantidad });
});

/** Borra el presupuesto. Lo ya pagado o recibido se conserva como movimientos sin partida. */
async function borrarMes(t: Consultas, uid: number, mes: string): Promise<void> {
  const deMes = 'partida_id IN (SELECT id FROM partidas WHERE user_id = ? AND mes = ?)';
  await t.correr(`UPDATE movimientos SET partida_id = NULL WHERE ${deMes}`, [uid, mes]);
  await t.correr(`UPDATE ahorro_movimientos SET partida_id = NULL WHERE ${deMes}`, [uid, mes]);
  await t.correr('DELETE FROM partidas WHERE user_id = ? AND mes = ?', [uid, mes]);
  await t.correr('DELETE FROM meses WHERE user_id = ? AND mes = ?', [uid, mes]);
}
meses.delete('/:mes', async (c) => {
  const uid = c.get('usuario').id;
  const mes = mesParam(c.req.param('mes'));
  await transaccion((t) => borrarMes(t, uid, mes));
  return c.json({ ok: true });
});

/** La otra mitad de un gasto que se paga en las dos quincenas. */
const segundaParte = z.object({ segunda: z.object({ planeado: f.montoPositivo, dia: f.dia }).nullable().default(null) });
const datosPartida = z.object({
  nombre: f.texto(), categoria_id: f.ref, sobre: f.si, planeado: f.monto, quincena: f.quincena, dia: f.dia,
});

meses.post('/:mes/partidas', async (c) => {
  const uid = c.get('usuario').id;
  const mes = mesParam(c.req.param('mes'));
  const { tipo, repetir, extra, cada_meses, segunda, ...d } = await leerCuerpo(c, datosPartida.and(segundaParte).and(z.object({ tipo: z.enum(['ingreso', 'gasto']), repetir: z.boolean().default(false), extra: z.boolean().default(false), cada_meses: f.cadaMeses })));
  if (segunda && (tipo !== 'gasto' || d.sobre)) throw new ErrorApi(422, 'Solo un gasto con fecha se puede dividir en dos quincenas.');
  if (extra && (repetir || d.sobre)) throw new ErrorApi(422, 'Un extra es solo de ese mes: no se repite ni es un gasto del día a día.');
  if (repetir && !d.planeado) throw new ErrorApi(422, 'Escriba el monto para poder repetirlo.');
  await exigirAbierto(db, uid, mes);
  await verificarRefs(db, uid, [['categorias', d.categoria_id]]);
  const id = await transaccion(async (t) => {
    // Si se repite, queda también en el catálogo, ligado para que no se agregue dos veces.
    const comun = { nombre: d.nombre, monto: d.planeado, quincena: d.quincena, dia: d.dia };
    const ref_id = !repetir ? null : tipo === 'ingreso' ? await insertar(t, 'ingresos', uid, { ...comun, desde: mes }) : await insertar(t, 'gastos_fijos', uid, { ...comun, categoria_id: d.categoria_id, sobre: d.sobre, cada_meses, desde: cada_meses > 1 ? mes : '', ...(segunda ? { monto2: segunda.planeado, dia2: segunda.dia } : {}) });
    if (segunda) await insertar(t, 'partidas', uid, { mes, tipo, ...d, ...segunda, quincena: 2, ref_id, extra: extra ? 1 : 0 });
    if (ref_id) await llevarALosSiguientes(t, uid, tipo, ref_id, mes);
    return insertar(t, 'partidas', uid, { mes, tipo, ...d, ref_id, extra: extra ? 1 : 0 });
  });
  return c.json({ id }, 201);
});

/** Cambia la línea de ese mes y, si viene `pago`, también si ya se pagó, cuánto, cuándo y con qué. `pago` en null la deja pendiente. */
partidas.put('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const p = await obtener<FilaPartida>(db, 'partidas', uid, idDe(c));
  await exigirAbierto(db, uid, p.mes);
  const { segunda, pago, ...d } = await leerCuerpo(c, datosPartida.and(segundaParte).and(z.object({ pago: z.object({ fecha: f.fecha, monto: f.montoPositivo, cuenta_id: f.ref }).nullable().optional() })));
  if (segunda && (p.tipo !== 'gasto' || d.sobre)) throw new ErrorApi(422, 'Solo un gasto con fecha se puede dividir en dos quincenas.');
  await verificarRefs(db, uid, [['categorias', d.categoria_id], ['cuentas', pago?.cuenta_id ?? null]]);
  if (pago && (d.sobre || p.tipo === 'ahorro')) throw new ErrorApi(422, 'Los pagos de esta línea se anotan uno por uno.');
  const montos = pago ? await montosDePago(uid, p, pago) : null;
  await transaccion(async (t) => {
    await actualizar(t, 'partidas', uid, p.id, d);
    const movs = await movimientosDe(t, uid, p.id);
    // Lo que nació en esta línea lleva su mismo nombre y categoría.
    if (p.tipo !== 'ahorro') await t.correr("UPDATE movimientos SET comercio = ?, categoria_id = ? WHERE partida_id = ? AND user_id = ? AND origen = 'presupuesto'", [d.nombre, d.categoria_id, p.id, uid]);
    if (pago === null && movs.length) await deshacer(t, uid, p);
    if (pago && !movs.length) {
      await registrar(t, uid, { ...p, ...d }, { ...pago, nota: '' }, montos!);
      await t.correr('UPDATE partidas SET hecho = 1 WHERE id = ? AND user_id = ?', [p.id, uid]);
    }
    if (pago && movs.length) {
      const m = movs[0]!;
      if (movs.length > 1 || m.moneda !== 'CRC') throw new ErrorApi(409, 'Esta línea tiene varios pagos o uno en otra moneda. Cámbielos uno por uno.');
      const otroMonto = pago.monto !== m.monto;
      if (otroMonto || pago.fecha !== m.fecha || pago.cuenta_id !== m.cuenta_id) {
        // Si solo cambió la fecha se conserva el tipo de cambio con que se registró.
        await actualizar(t, 'movimientos', uid, m.id, { fecha: pago.fecha, cuenta_id: pago.cuenta_id, ...(otroMonto || pago.cuenta_id !== m.cuenta_id ? { monto: pago.monto, ...montos! } : {}) });
        if (p.tipo === 'deuda' && p.ref_id && (otroMonto || pago.fecha !== m.fecha)) {
          await quitarPagosDeMovimientos(t, uid, [m.id]);
          await pagarDeuda(t, uid, p.ref_id, { fecha: pago.fecha, monto: pago.monto, movimiento_id: m.id, nota: m.nota });
        }
      }
    }
    if (segunda) await insertar(t, 'partidas', uid, { mes: p.mes, tipo: p.tipo, ref_id: p.ref_id, extra: p.extra, ...d, ...segunda, quincena: 2 });
  });
  return c.json({ ok: true });
});

partidas.delete('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const p = await obtener<FilaPartida>(db, 'partidas', uid, idDe(c));
  await exigirAbierto(db, uid, p.mes);
  await transaccion(async (t) => {
    await t.correr('UPDATE movimientos SET partida_id = NULL WHERE partida_id = ? AND user_id = ?', [p.id, uid]);
    await t.correr('UPDATE ahorro_movimientos SET partida_id = NULL WHERE partida_id = ? AND user_id = ?', [p.id, uid]);
    await t.correr('DELETE FROM partidas WHERE id = ? AND user_id = ?', [p.id, uid]);
  });
  return c.json({ ok: true });
});

interface PagoLinea { fecha: string; monto: number; cuenta_id: number | null; nota: string }
/** Los montos se convierten antes de abrir la transacción. */
const montosDePago = (uid: number, p: FilaPartida, d: Omit<PagoLinea, 'nota'>) => montosDe(uid, { tipo: p.tipo === 'ingreso' ? 'ingreso' : 'gasto', monto: d.monto, moneda: 'CRC', cuenta_id: d.cuenta_id });
async function registrar(t: Consultas, uid: number, p: FilaPartida, d: PagoLinea, montos: Awaited<ReturnType<typeof montosDe>>): Promise<void> {
  if (p.tipo === 'ahorro') {
    if (mesDe(d.fecha) !== p.mes) throw new ErrorApi(422, 'El depósito debe tener fecha de ese mes.');
    const ahorro = (await listarAhorros(t, uid)).find((a) => a.id === p.ref_id);
    if (!ahorro) throw new ErrorApi(409, 'El ahorro de esta partida ya no existe.');
    // Llena primero las cuotas pendientes de esa parte del mes y deja el resto como abono libre.
    let resto = d.monto;
    const { deLinea, deFecha } = calendario(p.mes, await pagoDe(t, uid));
    for (const q of ahorro.cuotas.filter((x) => x.mes === p.mes && deFecha(x.fecha) === deLinea(p) && x.pagado < x.planeado)) {
      const parte = Math.min(resto, q.planeado - q.pagado);
      if (parte <= 0) break;
      await insertar(t, 'ahorro_movimientos', uid, { ahorro_id: ahorro.id, fecha: d.fecha, monto: parte, fecha_cuota: q.fecha, partida_id: p.id, nota: d.nota });
      resto -= parte;
    }
    if (resto > 0) await insertar(t, 'ahorro_movimientos', uid, { ahorro_id: ahorro.id, fecha: d.fecha, monto: resto, partida_id: p.id, nota: d.nota });
  } else {
    const movimiento = await insertar(t, 'movimientos', uid, {
      tipo: p.tipo === 'ingreso' ? 'ingreso' : 'gasto', fecha: d.fecha, mes: p.mes, monto: d.monto, ...montos, cuenta_id: d.cuenta_id,
      categoria_id: p.categoria_id, comercio: p.nombre, nota: d.nota, origen: 'presupuesto', partida_id: p.id, creado: new Date().toISOString(),
    });
    if (p.tipo === 'deuda' && p.ref_id) await pagarDeuda(t, uid, p.ref_id, { fecha: d.fecha, monto: d.monto, movimiento_id: movimiento, nota: d.nota });
  }
}
/** Borra lo registrado desde el plan; las compras ligadas a mano o por Atajos solo se desligan. */
async function deshacer(t: Consultas, uid: number, p: FilaPartida): Promise<void> {
  const propios = await t.todos<{ id: number }>("SELECT id FROM movimientos WHERE partida_id = ? AND user_id = ? AND origen = 'presupuesto'", [p.id, uid]);
  await quitarPagosDeMovimientos(t, uid, propios.map((m) => m.id));
  await t.correr("DELETE FROM movimientos WHERE partida_id = ? AND user_id = ? AND origen = 'presupuesto'", [p.id, uid]);
  await t.correr('UPDATE movimientos SET partida_id = NULL WHERE partida_id = ? AND user_id = ?', [p.id, uid]);
  await t.correr('DELETE FROM ahorro_movimientos WHERE partida_id = ? AND user_id = ?', [p.id, uid]);
  await t.correr('UPDATE partidas SET hecho = 0 WHERE id = ? AND user_id = ?', [p.id, uid]);
}
interface MovLinea { id: number; fecha: string; monto: number; moneda: string; cuenta_id: number | null; nota: string; origen: string }
const movimientosDe = (q: Consultas, uid: number, partida: number) => q.todos<MovLinea>('SELECT id, fecha, monto, moneda, cuenta_id, nota, origen FROM movimientos WHERE partida_id = ? AND user_id = ? ORDER BY id', [partida, uid]);

/** Recibir, pagar o depositar una partida. */
partidas.post('/:id/registro', async (c) => {
  const uid = c.get('usuario').id;
  const p = await obtener<FilaPartida>(db, 'partidas', uid, idDe(c));
  await exigirAbierto(db, uid, p.mes);
  const d = await leerCuerpo(c, z.object({ fecha: f.fecha, monto: f.montoPositivo, cuenta_id: f.ref, completo: f.si, nota: f.opcional() }));
  await verificarRefs(db, uid, [['cuentas', d.cuenta_id]]);
  const montos = await montosDePago(uid, p, d);
  await transaccion(async (t) => {
    await registrar(t, uid, p, d, montos);
    await t.correr('UPDATE partidas SET hecho = ? WHERE id = ? AND user_id = ?', [d.completo, p.id, uid]);
  });
  return c.json({ ok: true }, 201);
});

/** Un gasto que se creó como un solo pago pasa a irse gastando poco a poco. Conserva lo pagado, junta en una sola línea
 *  lo que estaba en varias fechas y cambia también el gasto fijo, para que los meses siguientes salgan igual. */
partidas.put('/:id/dia-a-dia', async (c) => {
  const uid = c.get('usuario').id;
  const p = await obtener<FilaPartida>(db, 'partidas', uid, idDe(c));
  await exigirAbierto(db, uid, p.mes);
  if (p.tipo !== 'gasto' || p.extra) throw new ErrorApi(422, 'Solo un gasto que se repite puede pasar a gastos del día a día.');
  if (p.sobre) return c.json({ ok: true });
  await transaccion(async (t) => {
    const otras = p.ref_id ? await t.todos<{ id: number; planeado: number }>("SELECT id, planeado FROM partidas WHERE user_id = ? AND mes = ? AND tipo = 'gasto' AND ref_id = ? AND id <> ?", [uid, p.mes, p.ref_id, p.id]) : [];
    for (const o of otras) {
      await t.correr('UPDATE movimientos SET partida_id = ? WHERE partida_id = ? AND user_id = ?', [p.id, o.id, uid]);
      await t.correr('UPDATE listas SET partida_id = ? WHERE partida_id = ? AND user_id = ?', [p.id, o.id, uid]);
      await t.correr('DELETE FROM partidas WHERE id = ? AND user_id = ?', [o.id, uid]);
    }
    await actualizar(t, 'partidas', uid, p.id, { sobre: 1, hecho: 0, planeado: otras.reduce((s, o) => s + o.planeado, p.planeado) });
    const fijo = p.ref_id ? await t.uno<GastoFijo>('SELECT * FROM gastos_fijos WHERE id = ? AND user_id = ?', [p.ref_id, uid]) : null;
    if (!fijo) return;
    const pago = await pagoDe(t, uid);
    const veces = fijo.cada_pago && pago.forma !== 'mensual' ? periodosDe(p.mes, pago).length : 1;
    const cambio = { sobre: 1, monto: fijo.monto * veces + fijo.monto2, monto2: 0, dia2: 0, cada_pago: 0 };
    await actualizar(t, 'gastos_fijos', uid, fijo.id, cambio);
    await cambiarEnPresupuestos(t, uid, 'gasto', fijo, { ...fijo, ...cambio });
  });
  return c.json({ ok: true });
});
type GastoFijo = Parameters<typeof cambiarEnPresupuestos>[3] & { monto2: number };

/** Llegó o se pagó distinto de lo previsto y ya no se espera el resto, o al revés: todavía falta. Manda lo real. */
partidas.put('/:id/completo', async (c) => {
  const uid = c.get('usuario').id;
  const p = await obtener<FilaPartida>(db, 'partidas', uid, idDe(c));
  await exigirAbierto(db, uid, p.mes);
  const { completo } = await leerCuerpo(c, z.object({ completo: z.boolean() }));
  if (p.sobre) throw new ErrorApi(422, 'Un gasto del día a día no se marca como completo.');
  if (completo && !await db.uno('SELECT 1 x FROM movimientos WHERE partida_id = ? AND user_id = ? UNION ALL SELECT 1 x FROM ahorro_movimientos WHERE partida_id = ? AND user_id = ? LIMIT 1', [p.id, uid, p.id, uid])) throw new ErrorApi(422, 'Registre primero cuánto fue.');
  await db.correr('UPDATE partidas SET hecho = ? WHERE id = ? AND user_id = ?', [completo ? 1 : 0, p.id, uid]);
  return c.json({ ok: true });
});

partidas.delete('/:id/registro', async (c) => {
  const uid = c.get('usuario').id;
  const p = await obtener<FilaPartida>(db, 'partidas', uid, idDe(c));
  await exigirAbierto(db, uid, p.mes);
  await transaccion((t) => deshacer(t, uid, p));
  return c.json({ ok: true });
});
