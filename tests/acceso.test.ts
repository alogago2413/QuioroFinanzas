import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { Correo } from '../server/correo.ts';

process.env.DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), 'caudal-acceso-')), 'prueba.db')}`;
const { crearApp } = await import('../server/app.ts');
const { cliente, migrar } = await import('../server/db.ts');
const { sustituirEnvio } = await import('../server/correo.ts');
const { prepararCodigoInicial } = await import('../server/routes/acceso.ts');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const clave = 'Una-clave-de-prueba-1';
const otra = 'Otra-clave-distinta-1';
let app: ReturnType<typeof crearApp>;
let correos: Correo[] = [];
const sesion = () => {
  let cookie = '';
  return async (metodo: string, ruta: string, cuerpo?: unknown): Promise<{ estado: number; datos: Json }> => {
    const r = await app.request(`/api${ruta}`, { method: metodo, headers: { 'content-type': 'application/json', 'x-caudal': '1', cookie }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
    cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return { estado: r.status, datos: await r.json() };
  };
};
const jefa = sesion();
const enlace = () => correos.at(-1)!.texto.match(/#(\S+)/)?.[1] ?? '';
const contar = async (sql: string) => Number((await cliente.execute(sql)).rows[0]!.n);
const registro = (correo: string, extra: object = {}) => sesion()('POST', '/acceso/registro', { nombre: 'Ana Rojas', correo, clave, confirmar: clave, ...extra });
const entrar = (correo: string, c = clave, p = sesion()) => p('POST', '/acceso/entrar', { correo, clave: c });
async function cuentaLista(correo: string) {
  await registro(correo);
  await sesion()('POST', '/acceso/confirmar', { token: enlace(), clave });
  correos = [];
}

beforeAll(async () => {
  await migrar();
  app = crearApp();
  await jefa('POST', '/acceso/inicial', { codigo: await prepararCodigoInicial(), nombre: 'Jefa', correo: 'jefa@prueba.test', clave, confirmar: clave });
  sustituirEnvio(async (c) => { correos.push(c); });
});
beforeEach(async () => { correos = []; await cliente.execute('DELETE FROM limites'); });
afterAll(() => { sustituirEnvio(); cliente.close(); });

it('la cuenta nace al confirmar el correo y entra de una vez, sin aprobación', async () => {
  const r = await registro('ana@prueba.test');
  expect(r.estado).toBe(202);
  expect(correos.map((c) => c.para)).toEqual(['ana@prueba.test']);
  expect(correos[0]!.html + correos[0]!.texto).not.toContain('Ana Rojas');
  expect(await contar("SELECT COUNT(*) n FROM usuarios WHERE correo = 'ana@prueba.test'")).toBe(0);
  expect((await entrar('ana@prueba.test')).estado).toBe(401);
  const token = enlace();
  expect((await sesion()('POST', '/acceso/confirmar', { token, clave: 'no-es-la-clave' })).estado).toBe(403);
  const ana = sesion();
  expect((await ana('POST', '/acceso/confirmar', { token, clave })).estado).toBe(201);
  expect((await ana('GET', '/movimientos')).estado).toBe(200); // quedó adentro
  expect((await ana('GET', '/cuentas')).datos.some((x: Json) => x.tipo === 'efectivo')).toBe(true);
  expect((await sesion()('POST', '/acceso/confirmar', { token, clave })).estado).toBe(403);
  expect(correos).toHaveLength(1); // a quien administra no se le pide nada
  expect((await entrar('ana@prueba.test')).estado).toBe(200);
});
it('las cuentas que esperaban aprobación entran solas si el correo ya estaba confirmado', async () => {
  await cuentaLista('paula@prueba.test');
  const esperar = () => cliente.execute("UPDATE usuarios SET estado = 'pendiente' WHERE correo = 'paula@prueba.test'");
  await esperar();
  expect((await entrar('paula@prueba.test')).estado).toBe(403); // sin constancia de haber confirmado
  await sesion()('POST', '/acceso/olvido', { correo: 'paula@prueba.test' });
  expect((await sesion()('POST', '/acceso/restablecer', { token: enlace(), clave: otra, confirmar: otra })).estado).toBe(200);
  expect((await entrar('paula@prueba.test', otra)).estado).toBe(200);
  await esperar();
  await cliente.execute("INSERT INTO auditoria (fecha, actor, accion) VALUES ('2026-12-01', 'paula@prueba.test', 'Confirmó su correo y espera aprobación')");
  expect((await entrar('paula@prueba.test', clave)).estado).toBe(401);
  expect((await entrar('paula@prueba.test', otra)).estado).toBe(200);
  // Una cuenta bloqueada no se activa con ninguno de los dos caminos.
  await cliente.execute("UPDATE usuarios SET estado = 'bloqueado' WHERE correo = 'paula@prueba.test'");
  expect((await entrar('paula@prueba.test', otra)).estado).toBe(403);
});
it('con el registro cerrado nadie se inscribe', async () => {
  expect((await jefa('PUT', '/admin/registro', { modo: 'cerrado' })).estado).toBe(200);
  expect((await registro('tarde@prueba.test')).estado).toBe(403);
  await jefa('PUT', '/admin/registro', { modo: 'abierto' });
  expect((await registro('tarde@prueba.test')).estado).toBe(202);
});
it('la respuesta no revela si el correo ya tiene cuenta', async () => {
  const nueva = await registro('nueva@prueba.test');
  const repetida = await registro('jefa@prueba.test');
  expect(repetida).toEqual(nueva);
  expect(correos[1]).toMatchObject({ para: 'jefa@prueba.test', asunto: 'Ya tiene una cuenta en Caudal' });
  expect(correos[1]!.texto).not.toContain('#');
});
it('rechaza contraseñas distintas o débiles, nombres con enlaces y programas', async () => {
  for (const x of [{ confirmar: otra }, { clave: '1234567890', confirmar: '1234567890' }, { clave: 'aaaaaaaaaaaa', confirmar: 'aaaaaaaaaaaa' }, { clave: 'Password.2026', confirmar: 'Password.2026' }, { clave: 'sinmayuscula-9', confirmar: 'sinmayuscula-9' }, { clave: 'Sin-numeros-aqui', confirmar: 'Sin-numeros-aqui' }, { clave: 'Mariaperez-1', confirmar: 'Mariaperez-1' },
    { nombre: 'Gane en www.malo.com' }, { nombre: 'Eva <b>' }, { nombre: 'https://malo.test' }]) {
    await cliente.execute('DELETE FROM limites');
    expect((await registro('mariaperez@prueba.test', x)).estado).toBe(422);
  }
  expect((await registro('robot@prueba.test', { sitio: 'https://spam.test' })).estado).toBe(202);
  expect(correos).toHaveLength(0);
  expect((await registro('mariaperez@prueba.test', { nombre: "José D'Ávila-Núñez M." })).estado).toBe(202);
});
it('limita los registros por equipo, por correo y en total', async () => {
  const estados = [];
  for (let i = 0; i < 6; i += 1) estados.push((await registro(`masivo${i}@prueba.test`)).estado);
  expect(estados).toEqual([202, 202, 202, 202, 202, 429]);
  await cliente.execute('DELETE FROM limites');
  for (let i = 0; i < 4; i += 1) estados.push((await registro('victima@prueba.test')).estado);
  expect(estados.slice(6)).toEqual([202, 202, 202, 429]);
  await cliente.execute({ sql: "UPDATE limites SET cuenta = 60 WHERE clave = 'correos-acceso'", args: [] });
  await cliente.execute("DELETE FROM limites WHERE clave LIKE 'registro:%'");
  expect((await registro('fresca@prueba.test')).estado).toBe(429);
});
it('olvidó la contraseña: enlace de un uso, cierra sesiones y avisa', async () => {
  await cuentaLista('olga@prueba.test');
  const abierta = sesion();
  await entrar('olga@prueba.test', clave, abierta);
  const olvido = (correo: string) => sesion()('POST', '/acceso/olvido', { correo });
  const nadie = await olvido('nadie@prueba.test');
  expect(correos).toHaveLength(0);
  expect(await olvido('olga@prueba.test')).toEqual(nadie);
  expect(correos[0]!.para).toBe('olga@prueba.test');
  const token = enlace();
  const poner = (c: string, confirmar = c) => sesion()('POST', '/acceso/restablecer', { token, clave: c, confirmar });
  expect((await poner(otra, clave)).estado).toBe(422);
  expect((await poner(otra)).estado).toBe(200);
  expect((await poner(otra)).estado).toBe(403);
  expect((await abierta('GET', '/movimientos')).estado).toBe(401);
  expect((await entrar('olga@prueba.test')).estado).toBe(401);
  expect((await entrar('olga@prueba.test', otra)).estado).toBe(200);
  expect(correos.at(-1)).toMatchObject({ para: 'olga@prueba.test', asunto: 'Se cambió la contraseña de su cuenta' });
  // Un enlace vencido no sirve.
  await olvido('olga@prueba.test');
  await cliente.execute('UPDATE enlaces_clave SET vence = 1');
  expect((await sesion()('POST', '/acceso/restablecer', { token: enlace(), clave, confirmar: clave })).estado).toBe(403);
});
it('cambiar la contraseña pide confirmarla y avisa al correo', async () => {
  await cuentaLista('carla@prueba.test');
  const p = sesion();
  await entrar('carla@prueba.test', clave, p);
  expect((await p('PUT', '/acceso/clave', { actual: clave, clave: otra, confirmar: 'no-es-igual-a-la-otra' })).estado).toBe(422);
  expect((await p('PUT', '/acceso/clave', { actual: 'mala', clave: otra, confirmar: otra })).estado).toBe(403);
  expect(correos).toHaveLength(0);
  expect((await p('PUT', '/acceso/clave', { actual: clave, clave: otra, confirmar: otra })).estado).toBe(200);
  expect(correos.map((c) => [c.para, c.asunto])).toEqual([['carla@prueba.test', 'Se cambió la contraseña de su cuenta']]);
});
it('el correo nuevo se confirma antes de cambiarlo y se avisa al anterior', async () => {
  await cuentaLista('dora@prueba.test');
  const p = sesion();
  await entrar('dora@prueba.test', clave, p);
  expect((await p('PUT', '/acceso/perfil', { nombre: 'Dora', correo: 'dora2@prueba.test', actual: clave })).estado).toBe(202);
  expect(correos[0]!.para).toBe('dora2@prueba.test');
  expect((await entrar('dora2@prueba.test')).estado).toBe(401);
  expect((await p('POST', '/acceso/confirmar', { token: enlace(), clave })).estado).toBe(200);
  expect(correos.at(-1)!.para).toBe('dora@prueba.test');
  expect((await entrar('dora2@prueba.test')).estado).toBe(200);
});
it('la limpieza quita lo vencido y las solicitudes grandes se rechazan', async () => {
  const { limpiarVencidos } = await import('../server/seguridad.ts');
  await registro('vieja@prueba.test');
  await cliente.execute('UPDATE confirmaciones SET vence = 1');
  await limpiarVencidos();
  expect(await contar('SELECT COUNT(*) n FROM confirmaciones')).toBe(0);
  expect((await registro('grande@prueba.test', { sitio: 'x'.repeat(9000) })).estado).toBe(413);
});
