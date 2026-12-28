import { Hono } from 'hono';
import { z } from 'zod';
import { porSemanas } from '../../shared/periodos.ts';
import { trabajoConocido } from '../../shared/trabajo.ts';
import * as f from '../campos.ts';
import { monedaPrincipal } from '../cuentas.ts';
import { db } from '../db.ts';
import { ErrorApi, leerCuerpo } from '../errores.ts';
import { pagoDe } from '../pago.ts';
import { guardarPrestamista, leerPrestamista } from '../prestamos.ts';
import type { Entorno } from '../seguridad.ts';
import { tasasDe } from '../tasas.ts';

/** Datos de la propia persona. Se usan en los comprobantes, contratos y correos de Dinero prestado. */
export const perfil = new Hono<Entorno>();
perfil.get('/', async (c) => {
  const uid = c.get('usuario').id;
  const [datos, moneda, pago, colones] = await Promise.all([leerPrestamista(uid), monedaPrincipal(uid), pagoDe(db, uid), db.uno("SELECT 1 x FROM ajustes_usuario WHERE user_id = ? AND clave = 'colones'", [uid])]);
  return c.json({ ...datos, moneda, pago, colones: moneda === 'CRC' || Boolean(colones) });
});
const esquema = z.object({
  cedula: f.opcional(30), telefono: f.opcional(30), direccion: f.opcional(200), estado_civil: f.opcional(40), ocupacion: f.opcional(80), trabajo: f.opcional(120).transform((t) => trabajoConocido(t)?.nombre ?? t), lugar: f.opcional(80), como_pagar: f.opcional(300),
});
perfil.put('/', async (c) => {
  const uid = c.get('usuario').id;
  const { nombre, ...datos } = await leerCuerpo(c, esquema.extend({ nombre: f.nombrePersona }));
  await db.correr('UPDATE usuarios SET nombre = ? WHERE id = ?', [nombre, uid]);
  await guardarPrestamista(uid, datos);
  return c.json({ ok: true });
});
/** El recorrido de bienvenida se muestra una sola vez; en Mi perfil se puede ver de nuevo. */
perfil.put('/recorrido', async (c) => {
  await db.correr("INSERT INTO ajustes_usuario (user_id, clave, valor) VALUES (?, 'recorrido', ?) ON CONFLICT(user_id, clave) DO UPDATE SET valor = excluded.valor", [c.get('usuario').id, JSON.stringify(new Date().toISOString())]);
  return c.json({ ok: true });
});
/** Quien tiene otra moneda principal decide si también quiere que se le ofrezcan los colones al anotar. */
perfil.put('/colones', async (c) => {
  const uid = c.get('usuario').id;
  const { usar } = await leerCuerpo(c, z.object({ usar: z.boolean() }));
  if (usar) await db.correr("INSERT INTO ajustes_usuario (user_id, clave, valor) VALUES (?, 'colones', '1') ON CONFLICT DO NOTHING", [uid]);
  else await db.correr("DELETE FROM ajustes_usuario WHERE user_id = ? AND clave = 'colones'", [uid]);
  return c.json({ ok: true });
});
/** Cómo le pagan: de ahí sale en cuántas partes se divide cada mes del presupuesto. */
perfil.put('/pago', async (c) => {
  const uid = c.get('usuario').id;
  const { forma, fecha } = await leerCuerpo(c, z.object({ forma: z.enum(['mensual', 'quincenal', 'bisemanal', 'semanal']), fecha: f.fecha.or(z.literal('')).default('') })
    .refine((d) => !porSemanas(d.forma) || d.fecha, { path: ['fecha'], message: 'indique la fecha de un pago' }));
  await db.correr("INSERT INTO ajustes_usuario (user_id, clave, valor) VALUES (?, 'pago', ?) ON CONFLICT(user_id, clave) DO UPDATE SET valor = excluded.valor", [uid, JSON.stringify({ forma, fecha: porSemanas(forma) ? fecha : '' })]);
  return c.json({ ok: true });
});
/** La moneda con la que empieza cada movimiento y la que se supone si Wallet no la indica. */
perfil.put('/moneda', async (c) => {
  const uid = c.get('usuario').id;
  const { moneda } = await leerCuerpo(c, z.object({ moneda: f.moneda }));
  if (moneda !== 'CRC' && !(await tasasDe(uid)).some((t) => t.moneda === moneda)) throw new ErrorApi(422, 'Agregue primero esa moneda en Monedas.');
  await db.correr("INSERT INTO ajustes_usuario (user_id, clave, valor) VALUES (?, 'moneda', ?) ON CONFLICT(user_id, clave) DO UPDATE SET valor = excluded.valor", [uid, moneda]);
  return c.json({ ok: true });
});
