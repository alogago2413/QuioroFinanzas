import { Hono } from 'hono';
import { z } from 'zod';
import type { Moneda } from '../../shared/dinero.ts';
import { mesDe, sumarDias } from '../../shared/fechas.ts';
import * as f from '../campos.ts';
import { claveComercio, normalizar } from '../comercios.ts';
import { obtener } from '../crud.ts';
import { db, transaccion, type Consultas } from '../db.ts';
import { ErrorApi, leerCuerpo } from '../errores.ts';
import type { Entorno } from '../seguridad.ts';
import { ladoDe, tasasDe } from '../tasas.ts';

/** Movimientos que vienen del archivo del banco. El archivo lo lee la pantalla: aquí solo llegan sus filas. */
export const extracto = new Hono<Entorno>();
const DIAS_CERCA = 3; // el banco suele aplicar la compra uno o dos días después
const fila = z.object({ fecha: f.fecha, tipo: z.enum(['gasto', 'ingreso']), monto: f.montoPositivo, comercio: f.opcional(120), categoria_id: f.ref });
const filas = z.array(fila).min(1).max(500);
type Fila = z.output<typeof fila>;

/** La misma fila siempre da la misma clave; si en un día hay dos iguales, se numeran. Por eso subir el archivo otra vez no repite. */
function claves(cuenta: number, lista: Fila[]): string[] {
  const van = new Map<string, number>();
  return lista.map((x) => {
    const k = `banco:${cuenta}:${x.fecha}:${x.tipo}:${x.monto}:${normalizar(x.comercio)}`;
    const n = (van.get(k) ?? 0) + 1;
    van.set(k, n);
    return `${k}:${n}`;
  });
}
const yaSubidas = async (q: Consultas, uid: number, cuenta: number, desde: string, hasta: string) => new Set((await q.todos<{ id_externo: string }>(
  "SELECT id_externo FROM movimientos WHERE user_id = ? AND fecha BETWEEN ? AND ? AND origen = 'importado' AND cuenta_id = ? AND id_externo IS NOT NULL", [uid, desde, hasta, cuenta])).map((x) => x.id_externo));
const limites = (lista: Fila[]) => { const o = lista.map((x) => x.fecha).sort(); return [o[0]!, o.at(-1)!] as const; };

/** Antes de guardar: qué ya estaba, qué se parece a algo anotado y qué categoría le tocaría. */
extracto.post('/revisar', async (c) => {
  const uid = c.get('usuario').id;
  const d = await leerCuerpo(c, z.object({ cuenta_id: z.number().int().positive(), filas }));
  const cuenta = await obtener<{ id: number; moneda: Moneda }>(db, 'cuentas', uid, d.cuenta_id);
  const [desde, hasta] = limites(d.filas);
  const a = [uid, sumarDias(desde, -DIAS_CERCA), sumarDias(hasta, DIAS_CERCA)];
  const [subidas, anotados, wallet, reglas] = await Promise.all([
    yaSubidas(db, uid, cuenta.id, desde, hasta),
    // Lo de otra cuenta no se compara, salvo sus tarjetas ligadas. Lo que no dice con qué se pagó, sí.
    db.todos<{ id: number; tipo: string; fecha: string; monto: number; comercio: string; destino: number }>(`SELECT m.id, m.tipo, m.fecha, CASE WHEN m.cuenta_destino_id = ?1 THEN COALESCE(m.monto_destino, m.monto) ELSE COALESCE(m.monto_cuenta, m.monto) END monto, m.comercio, m.cuenta_destino_id = ?1 destino FROM movimientos m
      WHERE m.user_id = ?2 AND m.fecha BETWEEN ?3 AND ?4 AND (m.origen <> 'importado' OR m.cuenta_id IS NOT ?1) AND (m.cuenta_id IS NULL OR m.cuenta_id = ?1 OR m.cuenta_destino_id = ?1 OR m.cuenta_id IN (SELECT x.id FROM cuentas x WHERE x.user_id = ?2 AND x.banco_id = ?1 AND x.tipo <> 'credito'))`, [cuenta.id, ...a]),
    db.todos<{ id: number; tipo: string; fecha: string; monto: number; comercio: string }>("SELECT id, tipo, fecha, monto, comercio FROM compras_wallet WHERE user_id = ? AND fecha BETWEEN ? AND ? AND estado = 'pendiente' AND moneda = ? AND (cuenta_id IS NULL OR cuenta_id = ? OR cuenta_id IN (SELECT x.id FROM cuentas x WHERE x.banco_id = ? AND x.tipo <> 'credito'))", [...a, cuenta.moneda, cuenta.id, cuenta.id]),
    db.todos<{ comercio_norm: string; categoria_id: number }>('SELECT comercio_norm, categoria_id FROM reglas_comercio WHERE user_id = ?', [uid]),
  ]);
  const candidatos = [...anotados.map((m) => ({ ...m, tipo: m.tipo === 'transferencia' ? (m.destino ? 'ingreso' : 'gasto') : m.tipo, wallet: false })), ...wallet.map((m) => ({ ...m, wallet: true }))];
  const regla = new Map(reglas.map((r) => [r.comercio_norm, r.categoria_id]));
  const usados = new Set<object>();
  const ks = claves(cuenta.id, d.filas);
  return c.json(d.filas.map((x, i) => {
    const categoria_id = x.tipo === 'gasto' ? regla.get(claveComercio(x.comercio)) ?? null : null;
    if (subidas.has(ks[i]!)) return { estado: 'subido', con: null, categoria_id };
    const lejos = (m: { fecha: string }) => Math.abs(Date.parse(m.fecha) - Date.parse(x.fecha)) / 86_400_000;
    // Cada uno anotado corresponde a una sola fila: el más cercano en fecha.
    const igual = candidatos.filter((m) => !usados.has(m) && m.tipo === x.tipo && m.monto === x.monto && lejos(m) <= DIAS_CERCA).sort((m, n) => lejos(m) - lejos(n))[0];
    if (igual) usados.add(igual);
    return { estado: igual ? 'parecido' : 'nuevo', con: igual ? { id: igual.id, fecha: igual.fecha, comercio: igual.comercio, wallet: igual.wallet } : null, categoria_id };
  }));
});

/** Guarda lo escogido. `todas` son las filas completas del archivo, para numerar igual las repetidas aunque se deje alguna fuera. */
extracto.post('/', async (c) => {
  const uid = c.get('usuario').id;
  const d = await leerCuerpo(c, z.object({ cuenta_id: z.number().int().positive(), en_presupuesto: f.si.default(0), filas, escogidas: z.array(z.number().int().min(0)).min(1).max(500) }));
  const cuenta = await obtener<{ id: number; moneda: Moneda }>(db, 'cuentas', uid, d.cuenta_id);
  const ks = claves(cuenta.id, d.filas);
  const lista = [...new Set(d.escogidas)].map((i) => { const x = d.filas[i]; if (!x) throw new ErrorApi(422, 'Una de las filas escogidas no existe.'); return { ...x, k: ks[i]! }; });
  const suyas = new Set((await db.todos<{ id: number }>('SELECT id FROM categorias WHERE user_id = ?', [uid])).map((x) => x.id));
  if (lista.some((x) => x.categoria_id && !suyas.has(x.categoria_id))) throw new ErrorApi(422, 'Uno de los datos seleccionados ya no existe.');
  const tasa = cuenta.moneda === 'CRC' ? undefined : (await tasasDe(uid)).find((t) => t.moneda === cuenta.moneda);
  const enColones = (x: Fila) => (cuenta.moneda === 'CRC' ? x.monto : Math.round(x.monto * (tasa?.[ladoDe(x.tipo)] ?? 0)));
  const [desde, hasta] = limites(lista);
  const r = await transaccion(async (t) => {
    const ya = await yaSubidas(t, uid, cuenta.id, desde, hasta);
    const nuevas = lista.filter((x) => !ya.has(x.k));
    const cerrados = new Set((await t.todos<{ mes: string }>('SELECT mes FROM meses WHERE user_id = ? AND cerrado = 1', [uid])).map((x) => x.mes));
    const creado = new Date().toISOString();
    // En pocas consultas: la base en la nube limita cuánto puede durar una transacción.
    for (let i = 0; i < nuevas.length; i += 100) {
      const grupo = nuevas.slice(i, i + 100);
      await t.correr(`INSERT INTO movimientos (user_id, tipo, fecha, mes, monto, moneda, monto_crc, cuenta_id, categoria_id, comercio, origen, id_externo, en_presupuesto, creado) VALUES ${grupo.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'importado', ?, ?, ?)").join(', ')}`,
        grupo.flatMap((x) => [uid, x.tipo, x.fecha, mesDe(x.fecha), x.monto, cuenta.moneda, enColones(x), cuenta.id, x.categoria_id, x.comercio, x.k, d.en_presupuesto && !cerrados.has(mesDe(x.fecha)) ? 1 : 0, creado]));
    }
    // Lo que se clasificó aquí se recuerda para la próxima vez.
    const aprendidas = [...new Map(nuevas.filter((x) => x.categoria_id && claveComercio(x.comercio)).map((x) => [claveComercio(x.comercio), x.categoria_id!]))];
    for (let i = 0; i < aprendidas.length; i += 100) {
      const grupo = aprendidas.slice(i, i + 100);
      await t.correr(`INSERT INTO reglas_comercio (user_id, comercio_norm, categoria_id) VALUES ${grupo.map(() => '(?, ?, ?)').join(', ')} ON CONFLICT(user_id, comercio_norm) DO UPDATE SET categoria_id = excluded.categoria_id`, grupo.flatMap(([k, id]) => [uid, k, id]));
    }
    return { guardados: nuevas.length, repetidos: lista.length - nuevas.length, cerrados: d.en_presupuesto ? nuevas.filter((x) => cerrados.has(mesDe(x.fecha))).length : 0 };
  });
  return c.json(r, 201);
});
