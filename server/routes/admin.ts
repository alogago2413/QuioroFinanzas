import { Hono } from 'hono';
import { z } from 'zod';
import { correo, nombrePersona } from '../campos.ts';
import { db, transaccion } from '../db.ts';
import { ErrorApi, idDe, leerCuerpo } from '../errores.ts';
import { INACTIVIDAD } from '../../shared/sesion.ts';
import { TABLAS_ACCESO, TABLAS_USUARIO } from '../esquema.ts';
import { auditar, type Entorno, type Usuario } from '../seguridad.ts';
import { sembrarUsuario } from '../semillas.ts';
import { crearEnlace, modoRegistro } from './acceso.ts';
import { ENLACE_ATAJO, enlaceAtajo } from './atajos.ts';

// El superadministrador gestiona cuentas; nunca ve montos ni movimientos de otras personas.
export const admin = new Hono<Entorno>();

admin.get('/', async (c) => c.json({
  registro: await modoRegistro(),
  atajo: await enlaceAtajo(),
  usuarios: await db.todos(`SELECT u.id, u.correo, u.nombre, u.rol, u.estado, u.creado, u.ultimo_ingreso,
      EXISTS (SELECT 1 FROM sesiones s WHERE s.user_id = u.id AND s.vence BETWEEN ? AND ?) en_uso
    FROM usuarios u ORDER BY u.creado DESC, u.id DESC`, [Date.now(), Date.now() + INACTIVIDAD]),
}));
admin.get('/accesos', async (c) => c.json(await db.todos(`SELECT a.id, a.correo, u.nombre, a.fecha, a.resultado, a.ip, a.lugar, a.equipo FROM accesos a LEFT JOIN usuarios u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 500`)));
admin.get('/bitacora', async (c) => c.json(await db.todos('SELECT id, fecha, actor, accion, detalle FROM auditoria ORDER BY id DESC LIMIT 500')));

admin.put('/registro', async (c) => {
  const { modo } = await leerCuerpo(c, z.object({ modo: z.enum(['abierto', 'cerrado']) }));
  await db.correr("INSERT INTO ajustes_sistema (clave, valor) VALUES ('registro', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor", [modo]);
  await auditar(c.get('usuario').correo, modo === 'cerrado' ? 'Cerró el registro' : 'Abrió el registro');
  return c.json({ ok: true });
});

/** El enlace de iCloud del atajo ya armado. Vacío lo quita. Solo se acepta un enlace de Atajos: se muestra a todas las personas. */
admin.put('/atajo', async (c) => {
  const { enlace } = await leerCuerpo(c, z.object({ enlace: z.string().trim().max(200).refine((x) => !x || ENLACE_ATAJO.test(x), 'pegue el enlace de iCloud del atajo, el que empieza con https://www.icloud.com/shortcuts/') }));
  await db.correr("INSERT INTO ajustes_sistema (clave, valor) VALUES ('atajo_iphone', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor", [enlace]);
  await auditar(c.get('usuario').correo, enlace ? 'Cambió el atajo de iPhone' : 'Quitó el atajo de iPhone');
  return c.json({ ok: true });
});

async function objetivo(id: number): Promise<Usuario> {
  const u = await db.uno<Usuario>('SELECT id, correo, nombre, rol, estado FROM usuarios WHERE id = ?', [id]);
  if (!u) throw new ErrorApi(404, 'No se encontró a la persona.');
  return u;
}

/** Crea la cuenta ya activa. La contraseña la pone su dueño con un enlace de un solo uso: quien administra nunca la conoce. */
admin.post('/usuarios', async (c) => {
  const d = await leerCuerpo(c, z.object({ nombre: nombrePersona, correo, rol: z.enum(['usuario', 'superadmin']).default('usuario') }));
  const id = await transaccion(async (t) => {
    if (await t.uno('SELECT 1 x FROM usuarios WHERE correo = ?', [d.correo])) throw new ErrorApi(409, 'Ya hay una cuenta con ese correo.');
    const { id: nuevo } = await t.correr("INSERT INTO usuarios (correo, nombre, rol, estado, creado) VALUES (?, ?, ?, 'activo', ?)", [d.correo, d.nombre, d.rol, new Date().toISOString()]);
    if (d.rol === 'usuario') await sembrarUsuario(t, nuevo);
    return nuevo;
  });
  await auditar(c.get('usuario').correo, 'Creó la cuenta', d.correo);
  return c.json({ id, token: await crearEnlace(id) }, 201);
});

admin.put('/usuarios/:id', async (c) => {
  const u = await objetivo(idDe(c));
  const yo = c.get('usuario');
  if (u.id === yo.id) throw new ErrorApi(409, 'No puede cambiar su propio acceso.');
  const d = await leerCuerpo(c, z.object({ estado: z.enum(['activo', 'bloqueado']).optional(), rol: z.enum(['usuario', 'superadmin']).optional(), nombre: nombrePersona.optional(), correo: correo.optional() }));
  if (d.correo && d.correo !== u.correo && await db.uno('SELECT 1 x FROM usuarios WHERE correo = ?', [d.correo])) throw new ErrorApi(409, 'Ya hay una cuenta con ese correo.');
  if (d.rol === 'superadmin' && await db.uno('SELECT 1 x FROM movimientos WHERE user_id = ? UNION ALL SELECT 1 FROM meses WHERE user_id = ? LIMIT 1', [u.id, u.id])) {
    throw new ErrorApi(409, 'Esta persona ya lleva sus finanzas aquí. Cree una cuenta aparte para administrar.');
  }
  await transaccion(async (t) => {
    if (d.estado) {
      await t.correr('UPDATE usuarios SET estado = ? WHERE id = ?', [d.estado, u.id]);
      if (d.estado === 'activo' && (d.rol ?? u.rol) === 'usuario') await sembrarUsuario(t, u.id);
      if (d.estado === 'bloqueado') await t.correr('DELETE FROM sesiones WHERE user_id = ?', [u.id]);
    }
    if (d.rol) await t.correr('UPDATE usuarios SET rol = ? WHERE id = ?', [d.rol, u.id]);
    if (d.rol === 'usuario') await sembrarUsuario(t, u.id);
    if (d.nombre || d.correo) await t.correr('UPDATE usuarios SET nombre = ?, correo = ? WHERE id = ?', [d.nombre ?? u.nombre, d.correo ?? u.correo, u.id]);
  });
  if (d.estado) await auditar(yo.correo, d.estado === 'activo' ? (u.estado === 'pendiente' ? 'Activó la cuenta' : 'Desbloqueó la cuenta') : 'Bloqueó la cuenta', u.correo);
  if (d.rol) await auditar(yo.correo, d.rol === 'superadmin' ? 'Nombró superadministrador' : 'Quitó el rol de superadministrador', u.correo);
  if (d.correo && d.correo !== u.correo) await auditar(yo.correo, 'Cambió el correo de una cuenta', `${u.correo} por ${d.correo}`);
  return c.json({ ok: true });
});

admin.post('/usuarios/:id/enlace', async (c) => {
  const u = await objetivo(idDe(c));
  const token = await crearEnlace(u.id);
  await auditar(c.get('usuario').correo, 'Generó un enlace para cambiar la contraseña', u.correo);
  return c.json({ token }, 201);
});

admin.delete('/usuarios/:id', async (c) => {
  const u = await objetivo(idDe(c));
  const yo = c.get('usuario');
  if (u.id === yo.id) throw new ErrorApi(409, 'No puede borrar su propia cuenta.');
  const { correo } = await leerCuerpo(c, z.object({ correo: z.string() }));
  if (correo.trim().toLowerCase() !== u.correo) throw new ErrorApi(422, 'El correo escrito no coincide con el de la cuenta.');
  await transaccion(async (t) => {
    for (const tabla of [...TABLAS_USUARIO, ...TABLAS_ACCESO]) await t.correr(`DELETE FROM ${tabla} WHERE user_id = ?`, [u.id]);
    await t.correr('DELETE FROM usuarios WHERE id = ?', [u.id]);
  });
  await auditar(yo.correo, 'Borró la cuenta y todos sus datos', u.correo);
  return c.json({ ok: true });
});
