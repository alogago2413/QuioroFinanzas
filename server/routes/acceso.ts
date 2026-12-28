import { Hono } from 'hono';
import { z } from 'zod';
import { claveNueva, correo, texto } from '../campos.ts';
import { db, transaccion } from '../db.ts';
import { ErrorApi, leerCuerpo } from '../errores.ts';
import {
  abrirSesion, auditar, cerrarSesion, crearHash, exigirSesion, huella, iguales, ipDe, limitar, limpiarLimite,
  nuevoToken, usuarioDeSesion, verificarClave, type Entorno, type Usuario,
} from '../seguridad.ts';

// Código de un solo uso que se muestra en la consola del servidor mientras no haya superadministrador.
let codigoInicial: string | null = null;
export async function prepararCodigoInicial(): Promise<string | null> {
  codigoInicial = await faltaSuperadmin() ? nuevoToken(9) : null;
  return codigoInicial;
}
async function faltaSuperadmin(): Promise<boolean> {
  return !await db.uno("SELECT 1 x FROM usuarios WHERE rol = 'superadmin' AND clave_hash IS NOT NULL");
}
export const modoRegistro = async () =>
  (await db.uno<{ valor: string }>("SELECT valor FROM ajustes_sistema WHERE clave = 'registro'"))?.valor === 'cerrado' ? 'cerrado' : 'aprobacion';

export const acceso = new Hono<Entorno>();

acceso.get('/estado', async (c) => c.json({
  usuario: (await usuarioDeSesion(c))?.usuario ?? null, falta_superadmin: await faltaSuperadmin(), registro: await modoRegistro(),
}));

acceso.post('/inicial', async (c) => {
  await limitar(`inicial:${ipDe(c)}`, 10, 900);
  const d = await leerCuerpo(c, z.object({ codigo: texto(100), nombre: texto(80), correo, clave: claveNueva }));
  if (!codigoInicial || !await faltaSuperadmin() || !iguales(d.codigo, codigoInicial)) {
    throw new ErrorApi(403, 'El código no es válido. Use el que aparece en la consola del servidor.');
  }
  const hash = await crearHash(d.clave);
  // Administra las cuentas de los demás. No lleva finanzas propias, así que no se le crea nada más.
  const { id } = await db.correr("INSERT INTO usuarios (correo, nombre, clave_hash, rol, estado, creado) VALUES (?, ?, ?, 'superadmin', 'activo', ?)",
    [d.correo, d.nombre, hash, new Date().toISOString()]);
  codigoInicial = null;
  await auditar(d.correo, 'Configuró el sistema');
  await abrirSesion(c, id);
  return c.json({ ok: true }, 201);
});

acceso.post('/registro', async (c) => {
  await limitar(`registro:${ipDe(c)}`, 5, 3600);
  if (await faltaSuperadmin()) throw new ErrorApi(403, 'Primero debe configurarse el superadministrador.');
  if (await modoRegistro() === 'cerrado') throw new ErrorApi(403, 'El registro está cerrado por ahora.');
  const d = await leerCuerpo(c, z.object({ nombre: texto(80), correo, clave: claveNueva }));
  const hash = await crearHash(d.clave);
  const r = await db.correr("INSERT INTO usuarios (correo, nombre, clave_hash, creado) VALUES (?, ?, ?, ?) ON CONFLICT(correo) DO NOTHING",
    [d.correo, d.nombre, hash, new Date().toISOString()]);
  if (r.filas) await auditar(d.correo, 'Solicitó una cuenta');
  // Misma respuesta exista o no el correo, para no revelar quién tiene cuenta.
  return c.json({ mensaje: 'Solicitud recibida. Podrá entrar cuando el administrador la apruebe.' }, 202);
});

acceso.post('/entrar', async (c) => {
  const d = await leerCuerpo(c, z.object({ correo, clave: z.string().min(1).max(200) }));
  const claveLimite = `entrar:${huella(d.correo).slice(0, 24)}`;
  await limitar(`entrar-ip:${ipDe(c)}`, 60, 900);
  await limitar(claveLimite, 10, 900);
  const u = await db.uno<Usuario & { clave_hash: string | null }>('SELECT * FROM usuarios WHERE correo = ?', [d.correo]);
  if (!await verificarClave(d.clave, u?.clave_hash) || !u) throw new ErrorApi(401, 'El correo o la contraseña no coinciden.');
  if (u.estado === 'pendiente') throw new ErrorApi(403, 'Su cuenta todavía espera la aprobación del administrador.');
  if (u.estado === 'bloqueado') throw new ErrorApi(403, 'Su cuenta está bloqueada. Contacte al administrador.');
  await limpiarLimite(claveLimite);
  await abrirSesion(c, u.id);
  return c.json({ ok: true });
});

acceso.post('/salir', async (c) => { await cerrarSesion(c); return c.json({ ok: true }); });

acceso.post('/restablecer', async (c) => {
  await limitar(`restablecer:${ipDe(c)}`, 10, 900);
  const d = await leerCuerpo(c, z.object({ token: texto(100), clave: claveNueva }));
  const hash = await crearHash(d.clave);
  await transaccion(async (t) => {
    const enlace = await t.uno<{ user_id: number }>('SELECT user_id FROM enlaces_clave WHERE token_hash = ? AND vence > ?', [huella(d.token), Date.now()]);
    if (!enlace) throw new ErrorApi(403, 'El enlace ya se usó o venció. Pida uno nuevo al administrador.');
    await t.correr('UPDATE usuarios SET clave_hash = ? WHERE id = ?', [hash, enlace.user_id]);
    await t.correr('DELETE FROM enlaces_clave WHERE user_id = ?', [enlace.user_id]);
    await t.correr('DELETE FROM sesiones WHERE user_id = ?', [enlace.user_id]);
  });
  return c.json({ ok: true });
});

/** Cambiar el correo exige la contraseña: es la llave de la cuenta y a donde llegan los avisos. */
acceso.put('/perfil', exigirSesion, async (c) => {
  const u = c.get('usuario');
  const d = await leerCuerpo(c, z.object({ nombre: texto(80), correo: correo.optional(), actual: z.string().max(200).default('') }));
  if (d.correo && d.correo !== u.correo) {
    await limitar(`clave:${u.id}`, 10, 900);
    const fila = await db.uno<{ clave_hash: string }>('SELECT clave_hash FROM usuarios WHERE id = ?', [u.id]);
    if (!await verificarClave(d.actual, fila?.clave_hash)) throw new ErrorApi(403, 'La contraseña actual no es correcta.');
    if (await db.uno('SELECT 1 x FROM usuarios WHERE correo = ?', [d.correo])) throw new ErrorApi(409, 'Ese correo no se puede usar.');
    await db.correr('UPDATE usuarios SET correo = ? WHERE id = ?', [d.correo, u.id]);
    await auditar(d.correo, 'Cambió su correo', `Antes: ${u.correo}`);
  }
  await db.correr('UPDATE usuarios SET nombre = ? WHERE id = ?', [d.nombre, u.id]);
  return c.json({ ok: true });
});
acceso.put('/clave', exigirSesion, async (c) => {
  const u = c.get('usuario');
  await limitar(`clave:${u.id}`, 10, 900);
  const d = await leerCuerpo(c, z.object({ actual: z.string().min(1).max(200), clave: claveNueva }));
  const fila = await db.uno<{ clave_hash: string }>('SELECT clave_hash FROM usuarios WHERE id = ?', [u.id]);
  if (!await verificarClave(d.actual, fila?.clave_hash)) throw new ErrorApi(403, 'La contraseña actual no es correcta.');
  await db.correr('UPDATE usuarios SET clave_hash = ? WHERE id = ?', [await crearHash(d.clave), u.id]);
  await db.correr('DELETE FROM sesiones WHERE user_id = ? AND token_hash <> ?', [u.id, c.get('sesion')]);
  return c.json({ ok: true });
});
