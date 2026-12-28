import { Hono } from 'hono';
import { z } from 'zod';
import { hoy } from '../../shared/fechas.ts';
import * as f from '../campos.ts';
import { correoListo, enviarCorreo } from '../correo.ts';
import { ErrorApi, leerCuerpo } from '../errores.ts';
import { armarCorreo, guardarPreferencia, leerPreferencia, pagosPendientes } from '../recordatorios.ts';
import { limitar, type Entorno } from '../seguridad.ts';

export const recordatorios = new Hono<Entorno>();

recordatorios.get('/', async (c) => {
  const u = c.get('usuario');
  const p = await leerPreferencia(u.id);
  return c.json({ ...p, correo: u.correo, configurado: correoListo(), pagos: await pagosPendientes(u.id, p.dias) });
});
recordatorios.put('/', async (c) => {
  await guardarPreferencia(c.get('usuario').id, await leerCuerpo(c, z.object({ activo: f.si.transform(Boolean), dias: z.number().int().min(1).max(15) })));
  return c.json({ ok: true });
});

/** Manda un ejemplo, solo al correo de la propia persona y a lo sumo uno por minuto. */
recordatorios.post('/prueba', async (c) => {
  const u = c.get('usuario');
  if (!correoListo()) throw new ErrorApi(409, 'Todavía no hay un correo configurado para enviar.');
  await limitar(`correo-prueba:${u.id}`, 1, 60);
  const pagos = await pagosPendientes(u.id, (await leerPreferencia(u.id)).dias);
  const ejemplo = { clave: 'ejemplo', nombre: 'Pago de ejemplo', detalle: 'Así se verán sus avisos', fecha: hoy(), monto: 1_000_000, ruta: '/' };
  try { await enviarCorreo(armarCorreo(u.correo, u.nombre, pagos.length ? pagos : [ejemplo])); } catch (e) {
    console.error(JSON.stringify({ nivel: 'error', tarea: 'correo de prueba', error: (e as { code?: string }).code ?? (e as Error).name }));
    throw new ErrorApi(502, 'El servidor de correo no aceptó el envío. Revise los datos SMTP.');
  }
  return c.json({ ok: true });
});
