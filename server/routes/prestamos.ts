import { Hono } from 'hono';
import { z } from 'zod';
import { hoy } from '../../shared/fechas.ts';
import { FORMAS, MAX_CUOTAS, estadoPrestamo, revisarCondiciones, type AbonoBase, type Forma } from '../../shared/prestamos.ts';
import * as f from '../campos.ts';
import { correoComprobante, correoDeudor, enviarADeudor } from '../cobros.ts';
import { correoListo } from '../correo.ts';
import { actualizar, insertar, obtener, verificarRefs } from '../crud.ts';
import { db, transaccion, type Consultas } from '../db.ts';
import { ErrorApi, idDe, leerCuerpo } from '../errores.ts';
import { leerPrestamista, prestamosDe, type Abono, type Deudor, type Prestamo } from '../prestamos.ts';
import { limitar, type Entorno } from '../seguridad.ts';

export const prestamos = new Hono<Entorno>();

prestamos.get('/', async (c) => {
  const uid = c.get('usuario').id;
  const [deudores, lista, correos, prestamista] = await Promise.all([
    db.todos<Deudor>('SELECT * FROM deudores WHERE user_id = ? ORDER BY activo DESC, nombre', [uid]), prestamosDe(uid),
    db.todos('SELECT id, deudor_id, creado, tipo, asunto, para FROM deudor_correos WHERE user_id = ? ORDER BY id DESC LIMIT 200', [uid]), leerPrestamista(uid),
  ]);
  return c.json({ deudores, prestamos: lista, correos, prestamista, correo_listo: correoListo() });
});

const esquemaDeudor = z.object({
  nombre: f.texto(), cedula: f.opcional(30), correo: z.union([z.literal(''), f.correo]).default(''), telefono: f.opcional(30), direccion: f.opcional(200),
  estado_civil: f.opcional(40), ocupacion: f.opcional(80), nota: f.opcional(), activo: f.si.default(1),
});
prestamos.post('/deudores', async (c) => c.json({ id: await insertar(db, 'deudores', c.get('usuario').id, await leerCuerpo(c, esquemaDeudor)) }, 201));
prestamos.put('/deudores/:id', async (c) => { await actualizar(db, 'deudores', c.get('usuario').id, idDe(c), await leerCuerpo(c, esquemaDeudor)); return c.json({ ok: true }); });
prestamos.delete('/deudores/:id', async (c) => {
  const uid = c.get('usuario').id;
  const d = await obtener<Deudor>(db, 'deudores', uid, idDe(c));
  await transaccion(async (t) => {
    if (await t.uno('SELECT 1 x FROM prestamos WHERE user_id = ? AND deudor_id = ? LIMIT 1', [uid, d.id])) throw new ErrorApi(409, 'Esta persona tiene préstamos. Desactívela para conservar el historial.');
    await t.correr('DELETE FROM deudor_correos WHERE user_id = ? AND deudor_id = ?', [uid, d.id]);
    await t.correr('DELETE FROM deudores WHERE user_id = ? AND id = ?', [uid, d.id]);
  });
  return c.json({ ok: true });
});

const enviarOFallar = async (envio: Promise<void>) => {
  try { await envio; } catch (e) {
    console.error(JSON.stringify({ nivel: 'error', tarea: 'correo a deudor', error: (e as { code?: string }).code ?? (e as Error).name }));
    throw new ErrorApi(502, 'El servidor de correo no aceptó el envío. Revise la dirección e intente de nuevo.');
  }
};
/** Topes para que nadie use Caudal para enviar correo masivo. */
const limitarCorreos = async (uid: number, deudor: number) => { await limitar(`correo-deudor:${uid}:${deudor}`, 3, 600); await limitar(`correo-deudores:${uid}`, 40, 86_400); };
const conCorreo = (d: Deudor) => {
  if (!correoListo()) throw new ErrorApi(409, 'Todavía no hay un correo configurado para enviar.');
  if (!d.correo) throw new ErrorApi(422, 'Agregue primero el correo de la persona.');
};

/** El PDF lo arma el navegador; aquí solo se acepta un PDF y se adjunta. */
const PDF = z.string().max(480_000).default('');
function leerPdf(pdf: string): Buffer | null {
  if (!pdf) return null;
  const contenido = Buffer.from(pdf, 'base64');
  if (!contenido.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new ErrorApi(422, 'El archivo adjunto no es un PDF válido.');
  return contenido;
}
/** Con `enviar` en falso solo devuelve cómo quedaría, para revisarlo antes. */
prestamos.post('/deudores/:id/correo', async (c) => {
  const u = c.get('usuario');
  const d = await obtener<Deudor>(db, 'deudores', u.id, idDe(c));
  const p = await leerCuerpo(c, z.object({ tipo: z.enum(['recordatorio', 'estado']), prestamo_id: f.ref, mensaje: f.opcional(1000), enviar: z.boolean(), pdf: PDF }));
  const adjunto = p.tipo === 'estado' && p.enviar ? leerPdf(p.pdf) : null;
  const suyos = (await prestamosDe(u.id)).filter((x) => x.deudor_id === d.id && (p.prestamo_id ? x.id === p.prestamo_id : x.activo && x.estado.total > 0));
  if (!suyos.length) throw new ErrorApi(422, 'Esta persona no tiene préstamos pendientes.');
  const correo = await correoDeudor(u, d, suyos, p.tipo, p.mensaje);
  if (p.enviar) {
    conCorreo(d);
    if (p.tipo === 'estado' && !adjunto) throw new ErrorApi(422, 'Falta el PDF del estado de cuenta. Cargue la página de nuevo e intente otra vez.');
    await limitarCorreos(u.id, d.id);
    await enviarOFallar(enviarADeudor(u, d, p.tipo, adjunto ? { ...correo, adjunto: { nombre: `Estado-de-cuenta-${hoy()}.pdf`, contenido: adjunto } } : correo));
  }
  return c.json({ asunto: correo.asunto, texto: correo.texto, mensaje: correo.mensaje, html: correo.html });
});

const FORMA = Object.keys(FORMAS) as [Forma, ...Forma[]];
const esquema = z.object({
  deudor_id: z.number().int().positive(), concepto: f.texto(), moneda: f.moneda, monto: f.montoPositivo, tasa: z.number().min(0).max(200).default(0), tasa_mora: z.number().min(0).max(200).default(0), inicio: f.fecha,
  forma: z.enum(FORMA).default('libre'), plan_desde: f.fecha.optional(), primera: z.union([z.literal(''), f.fecha]).default(''), cuotas: z.number().int().min(0).max(MAX_CUOTAS).default(0), cuota: f.monto.default(0),
  dia1: f.dia.default(15), dia2: f.dia.default(30), cada: z.number().int().min(0).max(365).default(0),
  recordar: f.si.default(0), dias_aviso: z.number().int().min(0).max(15).default(2), insistir: z.number().int().min(0).max(30).default(7), activo: f.si.default(1), nota: f.opcional(),
});
async function preparar(uid: number, d: z.infer<typeof esquema>, abonos: AbonoBase[]) {
  await verificarRefs(db, uid, [['deudores', d.deudor_id]]);
  // Sin tasa no se cobra nada por atraso: el préstamo es sin intereses de ningún tipo.
  const p = { ...d, plan_desde: d.plan_desde ?? d.inicio, tasa_mora: d.tasa ? d.tasa_mora : 0, ...(d.forma === 'libre' ? { primera: '', cuotas: 0, cuota: 0, recordar: 0 } : d.forma === 'unico' ? { cuotas: 0, cuota: 0 } : {}) };
  if (p.inicio > hoy()) throw new ErrorApi(422, 'La fecha del préstamo no puede ser futura.');
  const problema = revisarCondiciones(p, abonos);
  if (problema) throw new ErrorApi(422, problema);
  if (p.recordar && !(await obtener<Deudor>(db, 'deudores', uid, p.deudor_id)).correo) throw new ErrorApi(422, 'Para enviarle recordatorios agregue primero el correo de la persona.');
  return p;
}
const abonosDe = (q: Consultas, uid: number, id: number) => q.todos<Abono>('SELECT id, prestamo_id, fecha, monto, cuota, medio, nota FROM prestamo_abonos WHERE user_id = ? AND prestamo_id = ?', [uid, id]);

prestamos.post('/', async (c) => {
  const uid = c.get('usuario').id;
  return c.json({ id: await insertar(db, 'prestamos', uid, await preparar(uid, await leerCuerpo(c, esquema), [])) }, 201);
});
prestamos.put('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const id = idDe(c);
  await actualizar(db, 'prestamos', uid, id, await preparar(uid, await leerCuerpo(c, esquema), await abonosDe(db, uid, id)));
  return c.json({ ok: true });
});
prestamos.delete('/:id', async (c) => {
  const uid = c.get('usuario').id;
  const p = await obtener<Prestamo>(db, 'prestamos', uid, idDe(c));
  await transaccion(async (t) => {
    await t.correr('DELETE FROM prestamo_abonos WHERE user_id = ? AND prestamo_id = ?', [uid, p.id]);
    await t.correr('DELETE FROM prestamos WHERE user_id = ? AND id = ?', [uid, p.id]);
  });
  return c.json({ ok: true });
});

const esquemaAbono = z.object({ fecha: f.fecha, monto: f.montoPositivo, cuota: z.number().int().min(0).max(MAX_CUOTAS).nullable().default(null), medio: f.opcional(60), nota: f.opcional() });
/** Guarda el abono solo si, junto con los demás, no supera lo que se debía. */
async function guardarAbono(uid: number, prestamoId: number, d: z.infer<typeof esquemaAbono>, id?: number): Promise<number> {
  if (d.fecha > hoy()) throw new ErrorApi(422, 'La fecha del abono no puede ser futura.');
  return transaccion(async (t) => {
    const p = await obtener<Prestamo>(t, 'prestamos', uid, prestamoId);
    const datos = { prestamo_id: p.id, fecha: d.fecha, monto: d.monto, cuota: p.forma === 'libre' ? null : d.cuota, medio: d.medio, nota: d.nota };
    if (id) await actualizar(t, 'prestamo_abonos', uid, id, datos);
    const nuevo = id ?? await insertar(t, 'prestamo_abonos', uid, datos);
    const abonos = await abonosDe(t, uid, p.id);
    const problema = revisarCondiciones(p, abonos);
    if (problema) throw new ErrorApi(422, problema);
    if (datos.cuota && datos.cuota > estadoPrestamo(p, abonos, hoy()).cuotas.length) throw new ErrorApi(422, 'Esa cuota no existe en el plan de pagos.');
    return nuevo;
  });
}
async function enviarComprobante(u: Entorno['Variables']['usuario'], abonoId: number, pdf: string): Promise<void> {
  const contenido = leerPdf(pdf);
  const a = await obtener<Abono>(db, 'prestamo_abonos', u.id, abonoId);
  const p = (await prestamosDe(u.id)).find((x) => x.id === a.prestamo_id)!;
  const d = await obtener<Deudor>(db, 'deudores', u.id, p.deudor_id);
  conCorreo(d);
  await limitarCorreos(u.id, d.id);
  await enviarOFallar(correoComprobante(u, d, p, a).then((x) => enviarADeudor(u, d, 'comprobante', contenido ? { ...x, adjunto: { nombre: `Comprobante-${a.id}.pdf`, contenido } } : x)));
}
prestamos.post('/:id/abonos', async (c) => {
  return c.json({ id: await guardarAbono(c.get('usuario').id, idDe(c), await leerCuerpo(c, esquemaAbono)) }, 201);
});
prestamos.put('/abonos/:id', async (c) => {
  const uid = c.get('usuario').id;
  const a = await obtener<Abono>(db, 'prestamo_abonos', uid, idDe(c));
  await guardarAbono(uid, a.prestamo_id, await leerCuerpo(c, esquemaAbono), a.id);
  return c.json({ ok: true });
});
prestamos.delete('/abonos/:id', async (c) => {
  const uid = c.get('usuario').id;
  await obtener<Abono>(db, 'prestamo_abonos', uid, idDe(c));
  await db.correr('DELETE FROM prestamo_abonos WHERE user_id = ? AND id = ?', [uid, idDe(c)]);
  return c.json({ ok: true });
});
prestamos.post('/abonos/:id/correo', async (c) => {
  await enviarComprobante(c.get('usuario'), idDe(c), (await leerCuerpo(c, z.object({ pdf: PDF }))).pdf);
  return c.json({ ok: true });
});
