import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { config } from './config.ts';
import { db, transaccion } from './db.ts';
import { ErrorApi } from './errores.ts';
import { INACTIVIDAD } from '../shared/sesion.ts';

export interface Usuario { id: number; correo: string; nombre: string; rol: 'usuario' | 'superadmin'; estado: 'pendiente' | 'activo' | 'bloqueado' }
export type Entorno = { Variables: { usuario: Usuario; sesion: string } };

// scrypt con parámetros recomendados por OWASP (N=2^15, r=8, p=3: 32 MB por cálculo).
const OPCIONES: ScryptOptions = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const scrypt = (clave: string, sal: Buffer) => new Promise<Buffer>((ok, mal) =>
  scryptCb(clave.normalize('NFKC'), sal, 32, OPCIONES, (e, r) => (e ? mal(e) : ok(r))));

export async function crearHash(clave: string): Promise<string> {
  const sal = randomBytes(16);
  return `scrypt$${sal.toString('base64')}$${(await scrypt(clave, sal)).toString('base64')}`;
}
const HASH_FALSO = crearHash(randomBytes(16).toString('hex'));
/** Si no hay hash, igual hace el cálculo para no revelar por tiempo si el correo existe. */
export async function verificarClave(clave: string, hash: string | null | undefined): Promise<boolean> {
  const [, sal, esperado] = (hash ?? await HASH_FALSO).split('$');
  const calculado = await scrypt(clave, Buffer.from(sal!, 'base64'));
  return timingSafeEqual(calculado, Buffer.from(esperado!, 'base64')) && Boolean(hash);
}

export const nuevoToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const huella = (token: string) => createHash('sha256').update(token).digest('hex');
export const iguales = (a: string, b: string) => timingSafeEqual(Buffer.from(huella(a)), Buffer.from(huella(b)));

const COOKIE = config.produccion ? '__Host-caudal' : 'caudal';

export async function abrirSesion(c: Context, userId: number): Promise<void> {
  const token = nuevoToken();
  await db.correr('DELETE FROM sesiones WHERE vence < ?', [Date.now()]);
  await db.correr('INSERT INTO sesiones (token_hash, user_id, creada, vence, equipo) VALUES (?, ?, ?, ?, ?)',
    [huella(token), userId, new Date().toISOString(), Date.now() + INACTIVIDAD, (c.req.header('user-agent') ?? '').slice(0, 200)]);
  await db.correr('UPDATE usuarios SET ultimo_ingreso = ? WHERE id = ?', [new Date().toISOString(), userId]);
  setCookie(c, COOKIE, token, { httpOnly: true, sameSite: 'Lax', secure: config.produccion, path: '/' }); // sin fecha: se borra al cerrar el navegador
}
/** Solo la persona usando el sistema alarga la sesión; las consultas automáticas no la mantienen abierta. */
export const alargarSesion = (sesion: string) => db.correr('UPDATE sesiones SET vence = ? WHERE token_hash = ? AND vence > ?', [Date.now() + INACTIVIDAD, sesion, Date.now()]);
export async function cerrarSesion(c: Context): Promise<void> {
  const token = getCookie(c, COOKIE);
  if (token) await db.correr('DELETE FROM sesiones WHERE token_hash = ?', [huella(token)]);
  deleteCookie(c, COOKIE, { path: '/', secure: config.produccion });
}

export async function usuarioDeSesion(c: Context): Promise<{ usuario: Usuario; sesion: string } | null> {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const sesion = huella(token);
  const usuario = await db.uno<Usuario>(
    `SELECT u.id, u.correo, u.nombre, u.rol, u.estado FROM sesiones s JOIN usuarios u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.vence BETWEEN ? AND ? AND u.estado = 'activo'`, [sesion, Date.now(), Date.now() + INACTIVIDAD + 60_000]); // el tope deja sin efecto las sesiones viejas de 30 días; el minuto es por si los relojes de dos servidores difieren
  return usuario ? { usuario, sesion } : null;
}

export const exigirSesion: MiddlewareHandler<Entorno> = async (c, next) => {
  const datos = await usuarioDeSesion(c);
  if (!datos) throw new ErrorApi(401, 'Inicie sesión para continuar.');
  c.set('usuario', datos.usuario);
  c.set('sesion', datos.sesion);
  await next();
};
export const exigirSuperadmin: MiddlewareHandler<Entorno> = async (c, next) => {
  if (c.get('usuario').rol !== 'superadmin') throw new ErrorApi(403, 'Solo el superadministrador puede entrar aquí.');
  await next();
};

/** Quien administra no lleva presupuesto: las rutas de finanzas son solo para las cuentas personales. */
export const exigirPersonal: MiddlewareHandler<Entorno> = async (c, next) => {
  if (c.get('usuario').rol !== 'usuario') throw new ErrorApi(403, 'La cuenta de administración no lleva finanzas. Entre con su cuenta personal.');
  await next();
};

/** CSRF: además de SameSite, exige un encabezado propio y que el origen sea este mismo sitio. */
export const protegerCsrf: MiddlewareHandler = async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    const origen = c.req.header('origin');
    const permitido = config.urlPublica ? new URL(config.urlPublica).host : c.req.header('host');
    if (c.req.header('x-caudal') !== '1' || (origen && (!URL.canParse(origen) || new URL(origen).host !== permitido))) {
      throw new ErrorApi(403, 'La solicitud no viene de esta aplicación.');
    }
  }
  await next();
};

export function ipDe(c: Context): string {
  if (config.confiarProxy) {
    const cadena = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim();
    if (cadena) return cadena;
  }
  try { return getConnInfo(c).remote.address ?? 'desconocida'; } catch { return 'desconocida'; }
}

export async function limitar(clave: string, maximo: number, segundos: number): Promise<void> {
  const ahora = Date.now();
  const fila = await transaccion((t) => t.uno<{ cuenta: number }>(
    `INSERT INTO limites (clave, cuenta, vence) VALUES (?, 1, ?)
     ON CONFLICT(clave) DO UPDATE SET cuenta = CASE WHEN vence < ? THEN 1 ELSE cuenta + 1 END,
       vence = CASE WHEN vence < ? THEN excluded.vence ELSE vence END
     RETURNING cuenta`, [clave, ahora + segundos * 1000, ahora, ahora]));
  if ((fila?.cuenta ?? 0) > maximo) throw new ErrorApi(429, 'Demasiados intentos. Espere unos minutos y vuelva a probar.');
}
export const limpiarLimite = (clave: string) => db.correr('DELETE FROM limites WHERE clave = ?', [clave]);

/** Quita lo vencido para que nadie llene la base con intentos. */
export async function limpiarVencidos(): Promise<void> {
  for (const tabla of ['limites', 'sesiones', 'enlaces_clave', 'confirmaciones']) await db.correr(`DELETE FROM ${tabla} WHERE vence < ?`, [Date.now()]);
}

export const auditar = (actor: string, accion: string, detalle = '') =>
  db.correr('INSERT INTO auditoria (fecha, actor, accion, detalle) VALUES (?, ?, ?, ?)', [new Date().toISOString(), actor, accion, detalle]);
