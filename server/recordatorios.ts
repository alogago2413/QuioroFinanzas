import { formatoDinero } from '../shared/dinero.ts';
import { fechaEnMes, fechaLarga, horaLocal, hoy, sumarDias, sumarMeses } from '../shared/fechas.ts';
import { pendienteDe } from '../shared/presupuesto.ts';
import { config } from './config.ts';
import { boton, destacado, ficha, parrafo, plantilla } from './correo-html.ts';
import { correoListo, enviarCorreo, type Correo, type Enviar } from './correo.ts';
import { db } from './db.ts';
import { cargarMes } from './mes.ts';

export interface Preferencia { activo: boolean; dias: number }
export interface Pago { clave: string; nombre: string; detalle: string; fecha: string; monto: number | null; ruta: string }

export const HORA = '07:00';      // Antes de esta hora no se envía nada.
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

export const cuando = (fecha: string, hoyIso: string) => (fecha < hoyIso ? `Venció el ${fechaLarga(fecha)}` : fecha === hoyIso ? 'Vence hoy' : fecha === sumarDias(hoyIso, 1) ? 'Vence mañana' : `Vence el ${fechaLarga(fecha)}`);

export function armarCorreo(para: string, nombre: string, pagos: Pago[], hoyIso = hoy()): Correo {
  const base = config.urlPublica;
  const total = pagos.reduce((t, p) => t + (p.monto ?? 0), 0);
  const primero = pagos[0]!;
  const asunto = (pagos.length === 1 ? `${primero.nombre}: ${cuando(primero.fecha, hoyIso).toLowerCase()}` : `Tiene ${pagos.length} pagos por hacer`).replace(/[\r\n]+/g, ' ');
  const saludo = `Hola, ${nombre}. Esto es lo que tiene por pagar:`;
  const pie = 'Cuando lo pague, regístrelo en Caudal y no se le vuelve a recordar. Puede cambiar o apagar estos avisos en Mi perfil.';
  const monto = (p: Pago) => (p.monto == null ? 'Revise el monto en su banco' : formatoDinero(p.monto));
  const texto = [saludo, '', ...pagos.map((p) => `- ${p.nombre} (${p.detalle}): ${monto(p)}. ${cuando(p.fecha, hoyIso)}.`), '', ...(total ? [`Total: ${formatoDinero(total)}`, ''] : []), pie, ...(base ? ['', base] : [])].join('\n');
  const html = plantilla({
    titulo: pagos.length === 1 ? 'Tiene un pago pendiente' : `Tiene ${pagos.length} pagos pendientes`, bajada: `Caudal, ${fechaLarga(hoyIso)}`, avance: pagos.map((p) => `${p.nombre}: ${cuando(p.fecha, hoyIso).toLowerCase()}`).join('. '), pie,
    contenido: [parrafo(saludo), total ? destacado({ rot: 'Total por pagar', valor: formatoDinero(total) }) : '',
      ...pagos.map((p) => ficha({ titulo: p.nombre, url: base ? base + p.ruta : undefined, estado: { texto: cuando(p.fecha, hoyIso), tono: p.fecha <= hoyIso ? 'alerta' : 'aviso' }, monto: p.monto == null ? undefined : formatoDinero(p.monto), detalle: [p.detalle, ...(p.monto == null ? ['Revise el monto en su banco.'] : [])] })),
      base ? boton('Abrir Caudal', base) : ''].join(''),
  });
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
export function programarRecordatorios(tarea: () => Promise<unknown>): () => void {
  if (!correoListo()) return () => {};
  let ocupado = false;
  const revisar = async () => {
    if (ocupado) return;
    ocupado = true;
    try { await tarea(); } catch (e) { console.error(JSON.stringify({ nivel: 'error', tarea: 'recordatorios', error: (e as Error).name })); } finally { ocupado = false; }
  };
  void revisar();
  const reloj = setInterval(() => void revisar(), 30 * 60_000);
  return () => clearInterval(reloj);
}
