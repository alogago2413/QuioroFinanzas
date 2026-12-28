import { formatoDinero } from '../shared/dinero.ts';
import { fechaEnMes, fechaLarga, horaLocal, hoy, sumarDias, sumarMeses } from '../shared/fechas.ts';
import { pendienteDe } from '../shared/presupuesto.ts';
import { config } from './config.ts';
import { correoListo, enviarCorreo, type Correo, type Enviar } from './correo.ts';
import { db } from './db.ts';
import { cargarMes } from './mes.ts';

export interface Preferencia { activo: boolean; dias: number }
export interface Pago { clave: string; nombre: string; detalle: string; fecha: string; monto: number | null; ruta: string }

const HORA = '07:00';      // Antes de esta hora no se envía nada.
const DIAS_ATRASO = 7;     // Un pago vencido deja de recordarse después de una semana.
const DETALLE = { gasto: 'Gasto fijo', deuda: 'Cuota de deuda', ahorro: 'Aporte a su ahorro', ingreso: '' } as const;

export async function leerPreferencia(uid: number): Promise<Preferencia> {
  const fila = await db.uno<{ valor: string }>("SELECT valor FROM ajustes_usuario WHERE user_id = ? AND clave = 'recordatorios'", [uid]);
  return { activo: true, dias: 3, ...(fila ? JSON.parse(fila.valor) as Partial<Preferencia> : {}) };
}
export async function guardarPreferencia(uid: number, p: Preferencia): Promise<void> {
  await db.correr("INSERT INTO ajustes_usuario (user_id, clave, valor) VALUES (?, 'recordatorios', ?) ON CONFLICT(user_id, clave) DO UPDATE SET valor = excluded.valor", [uid, JSON.stringify(p)]);
}

/** Lo que está sin pagar y vence de aquí a `dias`, o venció hace poco. */
export async function pagosPendientes(uid: number, dias: number, hoyIso = hoy()): Promise<Pago[]> {
  const desde = sumarDias(hoyIso, -DIAS_ATRASO);
  const hasta = sumarDias(hoyIso, dias);
  const cerca = (fecha: string) => fecha >= desde && fecha <= hasta;
  const meses = [...new Set([desde.slice(0, 7), hoyIso.slice(0, 7), hasta.slice(0, 7)])];
  const pagos: Pago[] = [];
  for (const mes of meses) {
    const datos = await cargarMes(uid, mes, hoyIso);
    if (!datos.existe || datos.cerrado) continue;
    for (const p of datos.partidas) {
      const fecha = fechaEnMes(mes, p.dia);
      const falta = pendienteDe(p);
      if (p.tipo === 'ingreso' || p.sobre || falta <= 0 || !cerca(fecha)) continue;
      pagos.push({ clave: `partida:${p.id}:${fecha}`, nombre: p.nombre, detalle: DETALLE[p.tipo], fecha, monto: falta, ruta: `/plan/${mes}/${p.id}` });
    }
  }
  const tarjetas = await db.todos<{ id: number; nombre: string; dia_pago: number; saldo_ref: number | null; saldo_mov: number }>(
    "SELECT id, nombre, dia_pago, saldo_ref, saldo_mov FROM cuentas WHERE user_id = ? AND tipo = 'credito' AND activo = 1 AND dia_pago > 0", [uid]);
  for (const t of tarjetas) for (const mes of meses) {
    const fecha = fechaEnMes(mes, t.dia_pago);
    if (!cerca(fecha)) continue;
    // Ya se pagó este periodo si hay una transferencia hacia la tarjeta después del vencimiento anterior.
    const pago = await db.uno("SELECT 1 x FROM movimientos WHERE user_id = ? AND tipo = 'transferencia' AND cuenta_destino_id = ? AND fecha > ? AND fecha <= ?",
      [uid, t.id, sumarDias(fechaEnMes(sumarMeses(mes, -1), t.dia_pago), DIAS_ATRASO), hoyIso]);
    if (!pago) pagos.push({ clave: `tarjeta:${t.id}:${fecha}`, nombre: t.nombre, detalle: 'Pago de tarjeta', fecha, monto: null, ruta: `/tarjetas/${t.id}` });
  }
  return pagos.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.nombre.localeCompare(b.nombre));
}

const escapar = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const cuando = (fecha: string, hoyIso: string) => (fecha < hoyIso ? `Venció el ${fechaLarga(fecha)}` : fecha === hoyIso ? 'Vence hoy' : fecha === sumarDias(hoyIso, 1) ? 'Vence mañana' : `Vence el ${fechaLarga(fecha)}`);

export function armarCorreo(para: string, nombre: string, pagos: Pago[], hoyIso = hoy()): Correo {
  const base = config.urlPublica;
  const total = pagos.reduce((t, p) => t + (p.monto ?? 0), 0);
  const primero = pagos[0]!;
  const asunto = (pagos.length === 1 ? `${primero.nombre}: ${cuando(primero.fecha, hoyIso).toLowerCase()}` : `Tiene ${pagos.length} pagos por hacer`).replace(/[\r\n]+/g, ' ');
  const saludo = `Hola, ${nombre}. Esto es lo que tiene por pagar:`;
  const pie = 'Cuando lo pague, regístrelo en Caudal y no se le vuelve a recordar. Puede cambiar o apagar estos avisos en Mi cuenta.';
  const monto = (p: Pago) => (p.monto == null ? 'Revise el monto en su banco' : formatoDinero(p.monto));
  const texto = [saludo, '', ...pagos.map((p) => `- ${p.nombre} (${p.detalle}): ${monto(p)}. ${cuando(p.fecha, hoyIso)}.`), '', ...(total ? [`Total: ${formatoDinero(total)}`, ''] : []), pie, ...(base ? ['', base] : [])].join('\n');
  const filas = pagos.map((p) => `<tr><td style="padding:14px 0;border-top:1px solid #dfe7e6"><b style="font-size:16px">${base ? `<a href="${escapar(base + p.ruta)}" style="color:#0c3440;text-decoration:none">${escapar(p.nombre)}</a>` : escapar(p.nombre)}</b><br><span style="color:#51666a">${p.detalle}</span><br><span style="color:${p.fecha <= hoyIso ? '#b3361a' : '#0b6560'};font-weight:600">${cuando(p.fecha, hoyIso)}</span></td><td align="right" style="padding:14px 0 14px 12px;border-top:1px solid #dfe7e6;font-weight:600;${p.monto == null ? 'font-size:13px;color:#51666a' : 'white-space:nowrap'}">${monto(p)}</td></tr>`).join('');
  const html = `<!doctype html><html lang="es"><body style="margin:0;padding:24px 12px;background:#eef3f3;font-family:Segoe UI,Arial,sans-serif;color:#0c3440;font-size:15px;line-height:1.5"><table role="presentation" align="center" width="100%" style="max-width:560px;background:#fff;border-radius:12px;border-collapse:separate"><tr><td style="background:#0c3440;color:#fff;padding:18px 24px;border-radius:12px 12px 0 0;font-size:18px;font-weight:700">Caudal</td></tr><tr><td style="padding:22px 24px"><p style="margin:0 0 14px">${escapar(saludo)}</p><table role="presentation" width="100%" style="border-collapse:collapse">${filas}${total ? `<tr><td style="padding:14px 0;border-top:2px solid #0c3440;font-weight:700">Total</td><td align="right" style="padding:14px 0;border-top:2px solid #0c3440;font-weight:700;white-space:nowrap">${formatoDinero(total)}</td></tr>` : ''}</table>${base ? `<p style="margin:18px 0"><a href="${escapar(base)}" style="background:#0b7a75;color:#fff;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:600">Abrir Caudal</a></p>` : ''}<p style="margin:16px 0 0;color:#51666a;font-size:13px">${pie}</p></td></tr></table></body></html>`;
  return { para, asunto, texto, html };
}

/** Manda un correo por persona si hay algo nuevo que avisar: una vez al acercarse la fecha y otra el día que vence. */
export async function revisarRecordatorios(enviar: Enviar = enviarCorreo, ahora = new Date()): Promise<number> {
  if (horaLocal(ahora) < HORA) return 0;
  const hoyIso = hoy(ahora);
  let enviados = 0;
  for (const u of await db.todos<{ id: number; correo: string; nombre: string }>("SELECT id, correo, nombre FROM usuarios WHERE estado = 'activo'")) {
    try {
      const { activo, dias } = await leerPreferencia(u.id);
      if (!activo) continue;
      const pagos = await pagosPendientes(u.id, dias, hoyIso);
      const etapa = (p: Pago) => `${p.clave}:${p.fecha <= hoyIso ? 'vence' : 'antes'}`;
      const ya = new Set((await db.todos<{ clave: string }>('SELECT clave FROM recordatorios WHERE user_id = ?', [u.id])).map((x) => x.clave));
      if (pagos.every((p) => ya.has(etapa(p)))) continue;
      await enviar(armarCorreo(u.correo, u.nombre, pagos, hoyIso));
      enviados += 1;
      for (const p of pagos) await db.correr('INSERT INTO recordatorios (user_id, clave, enviado) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [u.id, etapa(p), hoyIso]);
      await db.correr('DELETE FROM recordatorios WHERE user_id = ? AND enviado < ?', [u.id, sumarDias(hoyIso, -120)]);
    } catch (e) {
      // Sin correo ni montos en el registro. Se vuelve a intentar en la próxima revisión.
      console.error(JSON.stringify({ nivel: 'error', tarea: 'recordatorios', usuario: u.id, error: (e as { code?: string }).code ?? (e as Error).name }));
    }
  }
  return enviados;
}

/** Revisa al arrancar y cada media hora. Devuelve cómo detenerlo. */
export function programarRecordatorios(): () => void {
  if (!correoListo()) return () => {};
  let ocupado = false;
  const revisar = async () => {
    if (ocupado) return;
    ocupado = true;
    try { await revisarRecordatorios(); } catch (e) { console.error(JSON.stringify({ nivel: 'error', tarea: 'recordatorios', error: (e as Error).name })); } finally { ocupado = false; }
  };
  void revisar();
  const reloj = setInterval(() => void revisar(), 30 * 60_000);
  return () => clearInterval(reloj);
}
