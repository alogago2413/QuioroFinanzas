import { Hono } from 'hono';
import { z } from 'zod';
import * as f from '../campos.ts';
import { obtener } from '../crud.ts';
import { db, transaccion } from '../db.ts';
import { crearEmpresa, editarEmpresa, leerEmpresas, type Empresa } from '../empresas.ts';
import { ErrorApi, idDe, leerCuerpo } from '../errores.ts';
import type { Entorno } from '../seguridad.ts';
import { REGIMENES } from '../../shared/trabajo.ts';

/** Los lugares donde trabaja la persona. Cada uno tiene sus rebajos, sus incentivos y sus colillas. */
export const empresas = new Hono<Entorno>();
const esquema = z.object({ nombre: f.texto(120), sector: z.enum(['publica', 'privada']), pension: z.enum(REGIMENES), puesto: f.opcional(80), activo: f.si.default(1) });
empresas.get('/', async (c) => c.json((await leerEmpresas(db, c.get('usuario').id)).map(({ ajustes: _, ...e }) => e)));
empresas.post('/', async (c) => {
  const d = await leerCuerpo(c, esquema);
  return c.json({ id: await transaccion((t) => crearEmpresa(t, c.get('usuario').id, d)) }, 201);
});
empresas.put('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const d = await leerCuerpo(c, esquema);
  await transaccion(async (t) => editarEmpresa(t, uid, await obtener<Empresa>(t, 'empresas', uid, idDe(c)), d));
  return c.json({ ok: true });
});
empresas.delete('/:id', async (c) => {
  const uid = c.get('usuario').id;
  await transaccion(async (t) => {
    const { id } = await obtener<Empresa>(t, 'empresas', uid, idDe(c));
    if (await t.uno('SELECT 1 x FROM salarios WHERE user_id = ? AND empresa_id = ? LIMIT 1', [uid, id])) throw new ErrorApi(409, 'Esta empresa ya tiene salarios. Márquela como que ya no trabaja ahí para conservarlos.');
    for (const tabla of ['deudas', 'partidas']) await t.correr(`UPDATE ${tabla} SET empresa_id = NULL WHERE user_id = ? AND empresa_id = ?`, [uid, id]);
    await t.correr('DELETE FROM rubros WHERE user_id = ? AND empresa_id = ?', [uid, id]);
    await t.correr('DELETE FROM empresas WHERE user_id = ? AND id = ?', [uid, id]);
  });
  return c.json({ ok: true });
});
