import { Hono } from 'hono';
import { hoy, mesesEntre, sumarMeses } from '../../shared/fechas.ts';
import * as f from '../campos.ts';
import { db } from '../db.ts';
import { ErrorApi, leerCuerpo } from '../errores.ts';
import { TABLAS_USUARIO } from '../esquema.ts';
import { cargarMes, listarAhorros } from '../mes.ts';
import { auditar, type Entorno } from '../seguridad.ts';
import { z } from 'zod';
import { type Moneda } from '../../shared/dinero.ts';
import { insertar } from '../crud.ts';
import { monedaPrincipal } from '../cuentas.ts';
import { actualizarTasas, actualizarTasasDespues, completarPendientes, listarTasas, tasasDe, type Lado } from '../tasas.ts';
import { prestamosDe, saldosPrestados } from '../prestamos.ts';
import { avisosDe } from '../avisos.ts';

export const analisis = new Hono<Entorno>();

/** Las monedas de cada persona y a cuánto las cambia. El colón es la moneda en que se suman los totales. */
analisis.get('/tasas', async (c) => {
  actualizarTasasDespues();
  return c.json(await tasasDe(c.get('usuario').id));
});
analisis.get('/tasas/hacienda', async (c) => c.json(await listarTasas()));
analisis.post('/tasas/hacienda', async (c) => c.json(await actualizarTasas(true)));

const monedaParam = (v: string | undefined): Moneda => {
  const r = f.moneda.safeParse(v);
  if (!r.success || r.data === 'CRC') throw new ErrorApi(422, 'Esa moneda no se puede configurar.');
  return r.data;
};
analisis.put('/tasas/:moneda', async (c) => {
  const uid = c.get('usuario').id;
  const moneda = monedaParam(c.req.param('moneda'));
  const d = await leerCuerpo(c, z.object({ automatica: f.si.default(0), compra: z.number().min(0).max(1e9).default(0), venta: z.number().min(0).max(1e9).default(0) }));
  if (d.automatica && moneda !== 'USD') throw new ErrorApi(422, 'De Hacienda solo se toma el dólar. Escriba la compra y la venta.');
  if (!d.automatica && (!d.compra || !d.venta)) throw new ErrorApi(422, 'Escriba la compra y la venta.');
  if (!d.automatica && d.venta < d.compra) throw new ErrorApi(422, 'La venta no puede ser menor que la compra.');
  if (d.automatica) await actualizarTasas();
  const datos = { compra: d.automatica ? 0 : d.compra, venta: d.automatica ? 0 : d.venta, automatica: d.automatica, fecha: hoy() };
  const r = await db.correr('UPDATE tasas_usuario SET compra = ?, venta = ?, automatica = ?, fecha = ? WHERE user_id = ? AND moneda = ?', [datos.compra, datos.venta, datos.automatica, datos.fecha, uid, moneda]);
  if (!r.filas) await insertar(db, 'tasas_usuario', uid, { moneda, ...datos });
  await completarPendientes(uid);
  return c.json({ ok: true });
});
analisis.delete('/tasas/:moneda', async (c) => {
  const uid = c.get('usuario').id;
  const moneda = monedaParam(c.req.param('moneda'));
  if (await monedaPrincipal(uid) === moneda) throw new ErrorApi(409, 'Es su moneda principal. Escoja otra en Mi perfil antes de quitarla.');
  if (await db.uno('SELECT 1 x FROM cuentas WHERE user_id = ? AND moneda = ? LIMIT 1', [uid, moneda])) throw new ErrorApi(409, 'Tiene cuentas o tarjetas en esa moneda.');
  await db.correr('DELETE FROM tasas_usuario WHERE user_id = ? AND moneda = ?', [uid, moneda]);
  return c.json({ ok: true });
});

/** Gasto por tarjeta o cuenta en un mes, más los últimos seis para la tendencia. Aquí cuentan todas las compras. */
analisis.get('/tarjetas', async (c) => {
  const uid = c.get('usuario').id;
  const mes = f.mes.parse(c.req.query('mes') ?? hoy().slice(0, 7));
  const desde = sumarMeses(mes, -5);
  const filas = await db.todos<{ cuenta_id: number | null; mes: string; gasto: number; cantidad: number }>(
    `SELECT cuenta_id, substr(fecha, 1, 7) mes, SUM(monto_crc) gasto, COUNT(*) cantidad FROM movimientos
     WHERE user_id = ? AND tipo = 'gasto' AND fecha >= ? AND fecha <= ? GROUP BY 1, 2`, [uid, `${desde}-01`, `${mes}-31`]);
  const comercios = await db.todos(
    `SELECT cuenta_id, comercio, SUM(monto_crc) gasto, COUNT(*) cantidad FROM movimientos
     WHERE user_id = ? AND tipo = 'gasto' AND fecha >= ? AND fecha <= ? GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 200`, [uid, `${mes}-01`, `${mes}-31`]);
  const categorias = await db.todos(
    `SELECT cuenta_id, categoria_id, SUM(monto_crc) gasto, COUNT(*) cantidad FROM movimientos
     WHERE user_id = ? AND tipo = 'gasto' AND fecha >= ? AND fecha <= ? GROUP BY 1, 2 ORDER BY 3 DESC`, [uid, `${mes}-01`, `${mes}-31`]);
  return c.json({ mes, meses: mesesEntre(desde, mes), filas, comercios, categorias });
});

/** Para el menú: compras de Wallet por aprobar y si falta mostrar el recorrido de bienvenida. */
analisis.get('/pendientes', async (c) => {
  const uid = c.get('usuario').id;
  const [compras, visto] = await Promise.all([
    db.uno<{ n: number }>("SELECT COUNT(*) n FROM compras_wallet WHERE user_id = ? AND estado = 'pendiente'", [uid]),
    db.uno("SELECT 1 x FROM ajustes_usuario WHERE user_id = ? AND clave = 'recorrido'", [uid]),
  ]);
  return c.json({ por_aprobar: compras?.n ?? 0, recorrido: !visto });
});

analisis.get('/inicio', async (c) => {
  const uid = c.get('usuario').id;
  const mes = hoy().slice(0, 7);
  const [datos, ahorros, fondos, deudas, revisar, tasas, prestamos] = await Promise.all([
    cargarMes(uid, mes), listarAhorros(db, uid),
    db.todos<{ moneda: Moneda; saldo: number }>(
      'SELECT x.moneda, SUM(m.monto) saldo FROM fondos x JOIN fondo_movimientos m ON m.fondo_id = x.id WHERE x.user_id = ? AND x.activo = 1 GROUP BY x.moneda', [uid]),
    db.todos<{ moneda: Moneda; saldo: number }>('SELECT moneda, SUM(saldo) saldo FROM deudas WHERE user_id = ? AND activo = 1 GROUP BY moneda', [uid]),
    db.uno<{ n: number }>("SELECT COUNT(*) n FROM compras_wallet WHERE user_id = ? AND estado = 'pendiente'", [uid]), tasasDe(uid), prestamosDe(uid),
  ]);
  actualizarTasasDespues();
  const enColones = (filas: { moneda: string; saldo: number }[], lado: Lado) => filas.reduce((t, x) => t + Math.round(x.saldo * (x.moneda === 'CRC' ? 1 : tasas.find((y) => y.moneda === x.moneda)?.[lado] ?? 0)), 0);
  return c.json({
    mes: datos, por_aprobar: revisar?.n ?? 0,
    ahorrado: ahorros.filter((a) => a.activo).reduce((t, a) => t + a.saldo, 0),
    guardado: enColones(fondos, 'compra'), debe: enColones(deudas, 'venta'), le_deben: enColones(saldosPrestados(prestamos), 'compra'),
    avisos: await avisosDe(uid, datos, ahorros, prestamos),
  });
});

interface Periodo { ingresos: number; gastos: number; ahorros: number }
async function totales(uid: number, desde: string, hasta: string) {
  const meses = mesesEntre(desde, hasta);
  const serie = new Map<string, Periodo>(meses.map((m) => [m, { ingresos: 0, gastos: 0, ahorros: 0 }]));
  for (const x of await db.todos<{ mes: string; tipo: string; total: number }>(
    "SELECT mes, tipo, SUM(monto_crc) total FROM movimientos WHERE user_id = ? AND en_presupuesto = 1 AND tipo <> 'transferencia' AND mes BETWEEN ? AND ? GROUP BY 1, 2", [uid, desde, hasta])) {
    serie.get(x.mes)![x.tipo === 'ingreso' ? 'ingresos' : 'gastos'] = x.total;
  }
  for (const x of await db.todos<{ mes: string; total: number }>(
    'SELECT substr(fecha, 1, 7) mes, SUM(monto) total FROM ahorro_movimientos WHERE user_id = ? AND substr(fecha, 1, 7) BETWEEN ? AND ? GROUP BY 1', [uid, desde, hasta])) {
    serie.get(x.mes)!.ahorros = x.total;
  }
  const lista = meses.map((mes) => ({ mes, ...serie.get(mes)! }));
  const suma = (k: keyof Periodo) => lista.reduce((t, x) => t + x[k], 0);
  return { serie: lista, total: { ingresos: suma('ingresos'), gastos: suma('gastos'), ahorros: suma('ahorros') } };
}

analisis.get('/reportes', async (c) => {
  const uid = c.get('usuario').id;
  const hasta = f.mes.parse(c.req.query('hasta') ?? hoy().slice(0, 7));
  const desde = f.mes.parse(c.req.query('desde') ?? hasta);
  const largo = mesesEntre(desde, hasta).length;
  if (desde > hasta || largo > 60) throw new ErrorApi(422, 'Elija un periodo de 1 a 60 meses.');
  const antesHasta = sumarMeses(desde, -1);
  const antesDesde = sumarMeses(desde, -largo);
  const porCategoria = (a: string, b: string) => db.todos<{ categoria_id: number | null; total: number; cantidad: number }>(
    "SELECT categoria_id, SUM(monto_crc) total, COUNT(*) cantidad FROM movimientos WHERE user_id = ? AND en_presupuesto = 1 AND tipo = 'gasto' AND mes BETWEEN ? AND ? GROUP BY 1 ORDER BY 2 DESC", [uid, a, b]);
  const [actual, anterior, categorias, previas, plan, tendencia, comercios] = await Promise.all([
    totales(uid, desde, hasta), totales(uid, antesDesde, antesHasta), porCategoria(desde, hasta), porCategoria(antesDesde, antesHasta),
    db.todos<{ categoria_id: number | null; total: number }>("SELECT categoria_id, SUM(planeado) total FROM partidas WHERE user_id = ? AND tipo IN ('gasto','deuda') AND mes BETWEEN ? AND ? GROUP BY 1", [uid, desde, hasta]),
    totales(uid, sumarMeses(hasta, -11), hasta),
    db.todos("SELECT comercio, SUM(monto_crc) total, COUNT(*) cantidad FROM movimientos WHERE user_id = ? AND tipo = 'gasto' AND origen <> 'presupuesto' AND fecha BETWEEN ? AND ? GROUP BY 1 ORDER BY 2 DESC LIMIT 12", [uid, `${desde}-01`, `${hasta}-31`]),
  ]);
  return c.json({ desde, hasta, meses: largo, total: actual.total, anterior: anterior.total, categorias, previas, plan, tendencia: tendencia.serie, comercios });
});

/** Toda la información de la persona, para que nunca quede atrapada en el sistema. */
analisis.get('/exportar', async (c) => {
  const u = c.get('usuario');
  const datos: Record<string, unknown> = { aplicacion: 'Caudal', exportado: new Date().toISOString(), montos: 'enteros en céntimos' };
  for (const tabla of TABLAS_USUARIO) {
    datos[tabla] = (await db.todos<Record<string, unknown>>(`SELECT * FROM ${tabla} WHERE user_id = ?`, [u.id])).map(({ user_id: _, ...x }) => x);
  }
  await auditar(u.correo, 'Exportó sus datos');
  c.header('Content-Disposition', `attachment; filename="caudal-${hoy()}.json"`);
  return c.json(datos);
});
/** CSV para Excel en español: separado por punto y coma, con BOM y sin fórmulas ejecutables. */
analisis.get('/exportar/movimientos.csv', async (c) => {
  const uid = c.get('usuario').id;
  const filas = await db.todos<Record<string, string | number | null>>(
    `SELECT m.fecha, m.hora, m.tipo, m.comercio, k.nombre categoria, a.nombre cuenta, m.moneda, m.monto, m.monto_crc, m.nota, m.origen
     FROM movimientos m LEFT JOIN categorias k ON k.id = m.categoria_id LEFT JOIN cuentas a ON a.id = m.cuenta_id WHERE m.user_id = ? ORDER BY m.fecha DESC, m.id DESC`, [uid]);
  const celda = (v: string | number | null) => {
    if (typeof v === 'number') return (v / 100).toFixed(2).replace('.', ',');
    const t = v ?? '';
    return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replaceAll('"', '""')}"`;
  };
  const lineas = ['Fecha;Hora;Tipo;Comercio;Categoría;Cuenta;Moneda;Monto;Monto en colones;Nota;Origen', ...filas.map((x) => Object.values(x).map(celda).join(';'))];
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename="caudal-movimientos-${hoy()}.csv"`);
  return c.body(`\uFEFF${lineas.join('\r\n')}`);
});
