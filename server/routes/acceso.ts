import { Hono } from 'hono';
import { z } from 'zod';
import { claveNueva, correo, nombrePersona, texto } from '../campos.ts';
import { anotarAcceso } from '../accesos.ts';
import { config } from '../config.ts';
import { correoListo, enviarCorreo } from '../correo.ts';
import { avisar, correoCambioDireccion, correoClaveCambiada, correoConfirmar, correoOlvido, correoYaExiste, limitarCorreosAcceso } from '../correos-acceso.ts';
import { db, transaccion, type Consultas } from '../db.ts';
import { ErrorApi, leerCuerpo } from '../errores.ts';
import {
  alargarSesion, abrirSesion, auditar, cerrarSesion, crearHash, exigirSesion, huella, iguales, ipDe, limitar, limpiarLimite,
  nuevoToken, usuarioDeSesion, verificarClave, type Entorno, type Usuario,
} from '../seguridad.ts';
import { sembrarUsuario } from '../semillas.ts';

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
  (await db.uno<{ valor: string }>("SELECT valor FROM ajustes_sistema WHERE clave = 'registro'"))?.valor === 'cerrado' ? 'cerrado' : 'abierto';

const CONFIRMO = 'Confirmó su correo y espera aprobación';
/** Antes una cuenta confirmada esperaba la aprobación del administrador. Las que quedaron así se activan solas. */
async function activar(t: Consultas, id: number): Promise<void> {
  if ((await t.correr("UPDATE usuarios SET estado = 'activo' WHERE id = ? AND estado = 'pendiente'", [id])).filas) await sembrarUsuario(t, id);
}

export const acceso = new Hono<Entorno>();

const token = texto(100);
const repetida = z.string().max(200);
const exigirIguales = (d: { clave: string; confirmar: string }) => { if (d.clave !== d.confirmar) throw new ErrorApi(422, 'Las contraseñas no coinciden.'); };
/** Quien usa su propio correo o nombre como contraseña la regala. */
const exigirAjena = (clave: string, correoCuenta: string) => {
  const usuario = correoCuenta.split('@')[0]!;
  if (usuario.length >= 4 && clave.toLowerCase().includes(usuario) && clave.length < usuario.length + 8) throw new ErrorApi(422, 'La contraseña no puede ser su correo.');
};
/** Responde siempre a un mismo ritmo, para que el tiempo no diga si el correo tiene cuenta. */
async function parejo(tarea: () => Promise<void>): Promise<void> {
  const espera = new Promise((ok) => setTimeout(ok, config.produccion ? 3000 : 0));
  await Promise.all([tarea(), espera]);
}
async function crearConfirmacion(correoNuevo: string, x: { user_id?: number; nombre?: string; clave_hash?: string }): Promise<string> {
  const t = nuevoToken();
  await db.correr('DELETE FROM confirmaciones WHERE vence < ? OR user_id = ?', [Date.now(), x.user_id ?? null]);
  await db.correr('INSERT INTO confirmaciones (token_hash, user_id, correo, nombre, clave_hash, vence) VALUES (?, ?, ?, ?, ?, ?)',
    [huella(t), x.user_id ?? null, correoNuevo, x.nombre ?? '', x.clave_hash ?? null, Date.now() + 24 * 3600 * 1000]);
  return t;
}

acceso.get('/estado', async (c) => c.json({
  usuario: (await usuarioDeSesion(c))?.usuario ?? null, falta_superadmin: await faltaSuperadmin(), registro: correoListo() ? await modoRegistro() : 'cerrado', olvido: correoListo(),
}));

acceso.post('/inicial', async (c) => {
  await limitar(`inicial:${ipDe(c)}`, 10, 900);
  const d = await leerCuerpo(c, z.object({ codigo: texto(100), nombre: nombrePersona, correo, clave: claveNueva, confirmar: repetida }));
  exigirIguales(d);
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

/** La cuenta no existe hasta que su dueño abre el enlace del correo y escribe la contraseña que registró. */
acceso.post('/registro', async (c) => {
  await limitar(`registro:${ipDe(c)}`, 5, 3600);
  if (await faltaSuperadmin()) throw new ErrorApi(403, 'Primero debe configurarse el superadministrador.');
  if (!correoListo() || await modoRegistro() === 'cerrado') throw new ErrorApi(403, 'El registro está cerrado por ahora.');
  const d = await leerCuerpo(c, z.object({ nombre: nombrePersona, correo, clave: claveNueva, confirmar: repetida, sitio: z.string().max(500).default('') }));
  exigirIguales(d);
  exigirAjena(d.clave, d.correo);
  // Misma respuesta en todos los casos, para no revelar quién tiene cuenta.
  const respuesta = { mensaje: 'Le enviamos un correo. Abra el enlace para confirmar que es suyo; si no lo ve, revise Spam.' };
  if (d.sitio) return c.json(respuesta, 202); // campo invisible: solo lo llenan los programas
  await limitar(`registro-correo:${huella(d.correo).slice(0, 24)}`, 3, 86_400);
  await limitarCorreosAcceso();
  const clave_hash = await crearHash(d.clave);
  await parejo(async () => {
    const existe = await db.uno('SELECT 1 x FROM usuarios WHERE correo = ?', [d.correo]);
    const mensaje = existe ? correoYaExiste(d.correo) : correoConfirmar(d.correo, await crearConfirmacion(d.correo, { nombre: d.nombre, clave_hash }));
    try { await enviarCorreo(mensaje); } catch (e) {
      console.error(JSON.stringify({ nivel: 'error', tarea: 'correo de registro', error: (e as { code?: string }).code ?? (e as Error).name }));
      throw new ErrorApi(502, 'No se pudo enviar el correo. Intente de nuevo en unos minutos.');
    }
  });
  return c.json(respuesta, 202);
});

/** Pide la contraseña además del enlace: así nadie crea una cuenta a nombre de otro ni la activa un antivirus que abre los enlaces. */
acceso.post('/confirmar', async (c) => {
  await limitar(`confirmar:${ipDe(c)}`, 20, 900);
  const d = await leerCuerpo(c, z.object({ token, clave: z.string().min(1).max(200) }));
  const llave = huella(d.token);
  await limitar(`confirmar-token:${llave.slice(0, 24)}`, 8, 86_400);
  const x = await db.uno<{ user_id: number | null; correo: string; nombre: string; clave_hash: string | null; anterior: string | null }>(
    `SELECT f.user_id, f.correo, f.nombre, COALESCE(u.clave_hash, f.clave_hash) clave_hash, u.correo anterior
     FROM confirmaciones f LEFT JOIN usuarios u ON u.id = f.user_id WHERE f.token_hash = ? AND f.vence > ?`, [llave, Date.now()]);
  if (!x) throw new ErrorApi(403, 'El enlace ya se usó o venció. Vuelva a registrarse para recibir otro.');
  if (!await verificarClave(d.clave, x.clave_hash)) throw new ErrorApi(403, 'La contraseña no es la que registró.');
  const nueva = await transaccion(async (t) => {
    if (!(await t.correr('DELETE FROM confirmaciones WHERE token_hash = ?', [llave])).filas) throw new ErrorApi(403, 'El enlace ya se usó.');
    if (await t.uno('SELECT 1 x FROM usuarios WHERE correo = ?', [x.correo])) throw new ErrorApi(409, 'Ese correo ya tiene una cuenta. Entre con su contraseña.');
    await t.correr('DELETE FROM confirmaciones WHERE correo = ?', [x.correo]);
    if (x.user_id) { await t.correr('UPDATE usuarios SET correo = ? WHERE id = ?', [x.correo, x.user_id]); return 0; }
    const { id } = await t.correr("INSERT INTO usuarios (correo, nombre, clave_hash, estado, creado) VALUES (?, ?, ?, 'activo', ?)", [x.correo, x.nombre, x.clave_hash, new Date().toISOString()]);
    await sembrarUsuario(t, id);
    return id;
  });
  if (x.user_id) {
    await auditar(x.correo, 'Cambió su correo', `Antes: ${x.anterior}`);
    if (x.anterior) await avisar(correoCambioDireccion(x.anterior));
    return c.json({ mensaje: 'Correo confirmado. Desde ahora entre con esa dirección.' });
  }
  // Ya demostró que el correo es suyo y escribió su contraseña: entra de una vez.
  await auditar(x.correo, 'Confirmó su correo y creó su cuenta');
  await anotarAcceso(c, x.correo, nueva, 'entro');
  await abrirSesion(c, nueva);
  return c.json({ entro: true }, 201);
});

acceso.post('/olvido', async (c) => {
  await limitar(`olvido:${ipDe(c)}`, 5, 3600);
  if (!correoListo()) throw new ErrorApi(403, 'Pida al administrador un enlace para cambiar la contraseña.');
  const d = await leerCuerpo(c, z.object({ correo, sitio: z.string().max(500).default('') }));
  const respuesta = { mensaje: 'Si ese correo tiene una cuenta, le llegará un enlace para poner una contraseña nueva. Vence en 1 hora; si no lo ve, revise Spam.' };
  if (d.sitio) return c.json(respuesta, 202);
  await parejo(async () => {
    // Los fallos y los topes no se muestran: revelarían que la cuenta existe.
    try {
      const u = await db.uno<{ id: number; correo: string }>("SELECT id, correo FROM usuarios WHERE correo = ? AND estado <> 'bloqueado'", [d.correo]);
      if (!u) return;
      await limitar(`olvido-correo:${u.id}`, 5, 86_400);
      await enviarCorreo(correoOlvido(u.correo, await crearEnlace(u.id, 1)));
      await auditar(u.correo, 'Pidió un enlace para cambiar su contraseña');
    } catch (e) { console.error(JSON.stringify({ nivel: 'error', tarea: 'olvido de contraseña', error: (e as { code?: string }).code ?? (e as Error).name })); }
  });
  return c.json(respuesta, 202);
});

/** Enlace de un solo uso para poner la contraseña. Pedir otro anula el anterior. */
export async function crearEnlace(id: number, horas = 24): Promise<string> {
  const t = nuevoToken();
  await db.correr('DELETE FROM enlaces_clave WHERE user_id = ? OR vence < ?', [id, Date.now()]);
  await db.correr('INSERT INTO enlaces_clave (token_hash, user_id, vence) VALUES (?, ?, ?)', [huella(t), id, Date.now() + horas * 3600 * 1000]);
  return t;
}

acceso.post('/entrar', async (c) => {
  const d = await leerCuerpo(c, z.object({ correo, clave: z.string().min(1).max(200) }));
  const claveLimite = `entrar:${huella(d.correo).slice(0, 24)}`;
  await limitar(`entrar-ip:${ipDe(c)}`, 60, 900);
  await limitar(claveLimite, 10, 900);
  const u = await db.uno<Usuario & { clave_hash: string | null }>('SELECT * FROM usuarios WHERE correo = ?', [d.correo]);
  const correcta = await verificarClave(d.clave, u?.clave_hash);
  if (correcta && u?.estado === 'pendiente' && await db.uno('SELECT 1 x FROM auditoria WHERE actor = ? AND accion = ?', [u.correo, CONFIRMO])) {
    await transaccion((t) => activar(t, u.id));
    u.estado = 'activo';
  }
  await anotarAcceso(c, d.correo, u?.id ?? null, !correcta || !u ? 'clave' : u.estado === 'activo' ? 'entro' : u.estado);
  if (!correcta || !u) throw new ErrorApi(401, 'El correo o la contraseña no coinciden.');
  if (u.estado === 'pendiente') throw new ErrorApi(403, 'Falta confirmar su correo. Use «¿Olvidó su contraseña?» y abra el enlace que le llegará.');
  if (u.estado === 'bloqueado') throw new ErrorApi(403, 'Su cuenta está bloqueada. Contacte al administrador.');
  await limpiarLimite(claveLimite);
  await abrirSesion(c, u.id);
  return c.json({ ok: true });
});

acceso.post('/seguir', exigirSesion, async (c) => { await alargarSesion(c.get('sesion')); return c.json({ ok: true }); });
acceso.post('/salir', async (c) => { await cerrarSesion(c); return c.json({ ok: true }); });

acceso.post('/restablecer', async (c) => {
  await limitar(`restablecer:${ipDe(c)}`, 10, 900);
  const d = await leerCuerpo(c, z.object({ token, clave: claveNueva, confirmar: repetida }));
  exigirIguales(d);
  const hash = await crearHash(d.clave);
  const dueno = await transaccion(async (t) => {
    const enlace = await t.uno<{ user_id: number; correo: string }>('SELECT e.user_id, u.correo FROM enlaces_clave e JOIN usuarios u ON u.id = e.user_id WHERE e.token_hash = ? AND e.vence > ?', [huella(d.token), Date.now()]);
    if (!enlace) throw new ErrorApi(403, 'El enlace ya se usó o venció. Pida uno nuevo.');
    exigirAjena(d.clave, enlace.correo);
    await t.correr('UPDATE usuarios SET clave_hash = ? WHERE id = ?', [hash, enlace.user_id]);
    await activar(t, enlace.user_id); // el enlace llegó a su correo: queda confirmado
    for (const tabla of ['enlaces_clave', 'confirmaciones', 'sesiones']) await t.correr(`DELETE FROM ${tabla} WHERE user_id = ?`, [enlace.user_id]);
    return enlace;
  });
  await limpiarLimite(`entrar:${huella(dueno.correo).slice(0, 24)}`);
  await auditar(dueno.correo, 'Cambió su contraseña con un enlace');
  if (correoListo()) await avisar(correoClaveCambiada(dueno.correo));
  return c.json({ ok: true });
});

/** Cambiar el correo exige la contraseña: es la llave de la cuenta y a donde llegan los avisos. */
acceso.put('/perfil', exigirSesion, async (c) => {
  const u = c.get('usuario');
  const d = await leerCuerpo(c, z.object({ nombre: nombrePersona, correo: correo.optional(), actual: z.string().max(200).default('') }));
  if (d.correo && d.correo !== u.correo) {
    await limitar(`clave:${u.id}`, 10, 900);
    const fila = await db.uno<{ clave_hash: string }>('SELECT clave_hash FROM usuarios WHERE id = ?', [u.id]);
    if (!await verificarClave(d.actual, fila?.clave_hash)) throw new ErrorApi(403, 'La contraseña actual no es correcta.');
    if (await db.uno('SELECT 1 x FROM usuarios WHERE correo = ?', [d.correo])) throw new ErrorApi(409, 'Ese correo no se puede usar.');
    if (correoListo()) {
      await limitar(`cambio-correo:${u.id}`, 3, 86_400);
      await limitarCorreosAcceso();
      await db.correr('UPDATE usuarios SET nombre = ? WHERE id = ?', [d.nombre, u.id]);
      await enviarCorreo(correoConfirmar(d.correo, await crearConfirmacion(d.correo, { user_id: u.id })));
      return c.json({ ok: true, mensaje: `Abra el enlace que enviamos a ${d.correo}. Hasta entonces sigue entrando con el correo de siempre.` }, 202);
    }
    await db.correr('UPDATE usuarios SET correo = ? WHERE id = ?', [d.correo, u.id]);
    await auditar(d.correo, 'Cambió su correo', `Antes: ${u.correo}`);
  }
  await db.correr('UPDATE usuarios SET nombre = ? WHERE id = ?', [d.nombre, u.id]);
  return c.json({ ok: true });
});
acceso.put('/clave', exigirSesion, async (c) => {
  const u = c.get('usuario');
  await limitar(`clave:${u.id}`, 10, 900);
  const d = await leerCuerpo(c, z.object({ actual: z.string().min(1).max(200), clave: claveNueva, confirmar: repetida }));
  exigirIguales(d);
  exigirAjena(d.clave, u.correo);
  const fila = await db.uno<{ clave_hash: string }>('SELECT clave_hash FROM usuarios WHERE id = ?', [u.id]);
  if (!await verificarClave(d.actual, fila?.clave_hash)) throw new ErrorApi(403, 'La contraseña actual no es correcta.');
  await db.correr('UPDATE usuarios SET clave_hash = ? WHERE id = ?', [await crearHash(d.clave), u.id]);
  await db.correr('DELETE FROM sesiones WHERE user_id = ? AND token_hash <> ?', [u.id, c.get('sesion')]);
  await db.correr('DELETE FROM enlaces_clave WHERE user_id = ?', [u.id]);
  await auditar(u.correo, 'Cambió su contraseña');
  if (correoListo()) await avisar(correoClaveCambiada(u.correo));
  return c.json({ ok: true });
});
