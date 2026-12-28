import { Hono } from 'hono';
import { z } from 'zod';
import * as f from '../campos.ts';
import { monedaPrincipal } from '../cuentas.ts';
import { db } from '../db.ts';
import { ErrorApi, leerCuerpo } from '../errores.ts';
import { guardarPrestamista, leerPrestamista } from '../prestamos.ts';
import type { Entorno } from '../seguridad.ts';
import { tasasDe } from '../tasas.ts';

/** Datos de la propia persona. Se usan en los comprobantes, contratos y correos de Dinero prestado. */
export const perfil = new Hono<Entorno>();
perfil.get('/', async (c) => {
  const uid = c.get('usuario').id;
  const [datos, moneda] = await Promise.all([leerPrestamista(uid), monedaPrincipal(uid)]);
  return c.json({ ...datos, moneda });
});
const esquema = z.object({
  cedula: f.opcional(30), telefono: f.opcional(30), direccion: f.opcional(200), estado_civil: f.opcional(40), ocupacion: f.opcional(80), trabajo: f.opcional(120), lugar: f.opcional(80), como_pagar: f.opcional(300),
});
perfil.put('/', async (c) => {
  const uid = c.get('usuario').id;
  const { nombre, ...datos } = await leerCuerpo(c, esquema.extend({ nombre: f.nombrePersona }));
  await db.correr('UPDATE usuarios SET nombre = ? WHERE id = ?', [nombre, uid]);
  await guardarPrestamista(uid, datos);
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
