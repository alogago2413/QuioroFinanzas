import { Hono } from 'hono';
import type { InValue } from '@libsql/client';
import type { z } from 'zod';
import { db, transaccion, type Consultas } from './db.ts';
import { ErrorApi, idDe, leerCuerpo } from './errores.ts';
import type { Entorno } from './seguridad.ts';

/** Verifica que las referencias pertenezcan a la misma persona (evita leer o enlazar datos ajenos). */
export async function verificarRefs(q: Consultas, userId: number, refs: [tabla: string, id: number | null | undefined][]): Promise<void> {
  for (const [tabla, id] of refs) {
    if (id == null) continue;
    if (!await q.uno(`SELECT 1 x FROM ${tabla} WHERE id = ? AND user_id = ?`, [id, userId])) {
      throw new ErrorApi(422, 'Uno de los datos seleccionados ya no existe.');
    }
  }
}

export async function insertar(q: Consultas, tabla: string, userId: number, datos: Record<string, InValue>): Promise<number> {
  const campos = Object.keys(datos);
  const r = await q.correr(`INSERT INTO ${tabla} (user_id, ${campos.join(', ')}) VALUES (?${', ?'.repeat(campos.length)})`, [userId, ...Object.values(datos)]);
  return r.id;
}
export async function actualizar(q: Consultas, tabla: string, userId: number, id: number, datos: Record<string, InValue>): Promise<void> {
  const campos = Object.keys(datos);
  const r = await q.correr(`UPDATE ${tabla} SET ${campos.map((c) => `${c} = ?`).join(', ')} WHERE id = ? AND user_id = ?`, [...Object.values(datos), id, userId]);
  if (!r.filas) throw new ErrorApi(404, 'No se encontró el registro.');
}
export async function obtener<T>(q: Consultas, tabla: string, userId: number, id: number): Promise<T> {
  const fila = await q.uno<T>(`SELECT * FROM ${tabla} WHERE id = ? AND user_id = ?`, [id, userId]);
  if (!fila) throw new ErrorApi(404, 'No se encontró el registro.');
  return fila;
}

interface Opciones {
  orden: string;
  /** Columna calculada que acompaña al listado. */
  calculada?: string;
  refs?: Record<string, string>;
  /** Tablas y columnas que impiden borrar. */
  enUso?: [tabla: string, columna: string][];
  mensajeEnUso?: string;
  /** `id` viene solo al editar. */
  preparar?: (datos: Record<string, InValue>, userId: number, id?: number) => Record<string, InValue> | Promise<Record<string, InValue>>;
  /** Lleva el cambio (o el borrado, sin `despues`) a los presupuestos ya creados, cuando la persona lo pide con `?aplicar=1`. Devuelve en cuántos cambió. */
  enPresupuestos?: (q: Consultas, userId: number, antes: Record<string, InValue>, despues: Record<string, InValue> | null) => Promise<number>;
  /** Lo que depende del cambio ya guardado. */
  despues?: (userId: number) => Promise<void>;
}

/** Mantenimiento estándar: listar, crear, editar y borrar, siempre limitado a la persona de la sesión.
 *  Tabla y columnas salen del código (esquema zod), nunca de la solicitud. */
export function crud(tabla: string, esquema: z.ZodType<Record<string, InValue>>, op: Opciones) {
  const r = new Hono<Entorno>();
  const preparar = async (userId: number, datos: Record<string, InValue>, id?: number) => {
    await verificarRefs(db, userId, Object.entries(op.refs ?? {}).map(([campo, t]) => [t, datos[campo] as number | null]));
    return op.preparar ? op.preparar(datos, userId, id) : datos;
  };
  r.get('/', async (c) => c.json(await db.todos(`SELECT *${op.calculada ? `, ${op.calculada}` : ''} FROM ${tabla} WHERE user_id = ? ORDER BY ${op.orden}`, [c.get('usuario').id])));
  r.post('/', async (c) => {
    const uid = c.get('usuario').id;
    const id = await insertar(db, tabla, uid, await preparar(uid, await leerCuerpo(c, esquema)));
    await op.despues?.(uid);
    return c.json({ id }, 201);
  });
  r.put('/:id', async (c) => {
    const uid = c.get('usuario').id;
    const id = idDe(c);
    const datos = await preparar(uid, await leerCuerpo(c, esquema), id);
    const meses = await transaccion(async (t) => {
      const antes = await obtener<Record<string, InValue>>(t, tabla, uid, id);
      await actualizar(t, tabla, uid, id, datos);
      return c.req.query('aplicar') === '1' && op.enPresupuestos ? op.enPresupuestos(t, uid, antes, datos) : 0;
    });
    await op.despues?.(uid);
    return c.json({ ok: true, meses });
  });
  r.delete('/:id', async (c) => {
    const uid = c.get('usuario').id;
    const id = idDe(c);
    for (const [t, col] of op.enUso ?? []) {
      if (await db.uno(`SELECT 1 x FROM ${t} WHERE user_id = ? AND ${col} = ? LIMIT 1`, [uid, id])) {
        throw new ErrorApi(409, op.mensajeEnUso ?? 'Está en uso. Puede desactivarlo en lugar de borrarlo.');
      }
    }
    const meses = await transaccion(async (t) => {
      const antes = await obtener<Record<string, InValue>>(t, tabla, uid, id);
      await t.correr(`DELETE FROM ${tabla} WHERE id = ? AND user_id = ?`, [id, uid]);
      return c.req.query('aplicar') === '1' && op.enPresupuestos ? op.enPresupuestos(t, uid, antes, null) : 0;
    });
    return c.json({ ok: true, meses });
  });
  return r;
}
