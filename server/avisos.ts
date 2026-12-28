import type { Moneda } from '../shared/dinero.ts';
import { fechaCorta, fechaEnMes, hoy, mesDe, nombreMes, sumarMeses } from '../shared/fechas.ts';
import { diasEntre } from '../shared/prestamos.ts';
import { db } from './db.ts';
import type { AhorroCompleto, DatosMes } from './mes.ts';
import type { PrestamoConEstado } from './prestamos.ts';
import { pagosPendientes } from './recordatorios.ts';

/** Algo que la persona debería atender. `grave`: ya pasó la fecha o el dinero no alcanza. */
export interface Aviso { clave: string; tema: 'pago' | 'ahorro' | 'cobro' | 'gasto' | 'deuda' | 'salario'; grave: boolean; titulo: string; detalle: string; monto: number | null; moneda: Moneda; ruta: string }
interface Deuda { id: number; nombre: string; moneda: Moneda; saldo: number; tasa: number; cuota: number; cargo: number; dia: number; inicio: string; en_presupuesto: number; en_planilla: number; ultimo: string | null }

const DIAS_CERCA = 3;        // Un pago se avisa desde tres días antes.
const DIAS_SIN_ABONO = 30;   // Un préstamo sin plan de pagos se avisa si pasa un mes sin abonos.
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const hace = (dias: number) => (dias <= 0 ? 'hoy' : dias === 1 ? 'desde ayer' : `hace ${dias} días`);

/** Pagos que ya vencieron o están por vencer. Lo atrasado del mes no deja de avisarse hasta que se paga. */
async function dePagos(uid: number, mes: DatosMes, hoyIso: string): Promise<Aviso[]> {
  const aviso = (clave: string, nombre: string, fecha: string, monto: number | null, ruta: string): Aviso => ({
    clave, tema: 'pago', grave: fecha < hoyIso, titulo: fecha < hoyIso ? `No ha pagado ${nombre}` : `${nombre} vence ${fecha === hoyIso ? 'hoy' : 'pronto'}`,
    detalle: fecha < hoyIso ? `Venció el ${fechaCorta(fecha)}, ${hace(diasEntre(fecha, hoyIso))}` : `Vence el ${fechaCorta(fecha)}`, monto, moneda: 'CRC', ruta,
  });
  const cerca = (await pagosPendientes(uid, DIAS_CERCA, hoyIso)).filter((p) => p.detalle !== 'Aporte a su ahorro').map((p) => aviso(p.clave, p.nombre, p.fecha, p.monto, p.ruta));
  const vistas = new Set(cerca.map((a) => a.clave));
  const viejas = mes.resumen.pendientes.filter((p) => p.atrasado && (p.tipo === 'gasto' || p.tipo === 'deuda') && !mes.partidas.find((x) => x.id === p.partida_id)?.sobre)
    .map((p) => aviso(`partida:${p.partida_id}:${p.fecha}`, p.nombre, p.fecha, p.monto, `/plan/${mes.mes}/${p.partida_id}`));
  return [...cerca, ...viejas.filter((a) => !vistas.has(a.clave))];
}

const deAhorros = (ahorros: AhorroCompleto[], hoyIso: string): Aviso[] => ahorros.filter((a) => a.activo).flatMap((a) => {
  const vencidas = a.cuotas.filter((c) => c.fecha < hoyIso && c.pagado < c.planeado);
  // Si ya llegó a la meta con abonos libres, las cuotas que quedaron no importan.
  if (!vencidas.length || (a.meta > 0 && a.saldo >= a.meta)) return [];
  return [{ clave: `ahorro:${a.id}`, tema: 'ahorro' as const, grave: vencidas.length > 1, titulo: `Su ahorro ${a.nombre} va atrasado`, detalle: `Le ${vencidas.length === 1 ? 'falta' : 'faltan'} ${plural(vencidas.length, 'aporte', 'aportes')} desde el ${fechaCorta(vencidas[0]!.fecha)}`,
    monto: vencidas.reduce((t, c) => t + c.planeado - c.pagado, 0), moneda: 'CRC' as const, ruta: `/ahorros/${a.id}` }];
});

async function deCobros(uid: number, prestamos: PrestamoConEstado[], hoyIso: string): Promise<Aviso[]> {
  const activos = prestamos.filter((p) => p.activo && p.estado.total > 0);
  if (!activos.length) return [];
  const nombres = new Map((await db.todos<{ id: number; nombre: string }>('SELECT id, nombre FROM deudores WHERE user_id = ?', [uid])).map((d) => [d.id, d.nombre]));
  return activos.flatMap((p): Aviso[] => {
    const ultimo = p.abonos.reduce((t, a) => (a.fecha > t ? a.fecha : t), '');
    const dias = diasEntre(ultimo || p.inicio, hoyIso);
    const base = { clave: `cobro:${p.id}`, tema: 'cobro' as const, moneda: p.moneda, ruta: `/prestado/persona/${p.deudor_id}` };
    const quien = nombres.get(p.deudor_id) ?? 'Una persona';
    const pagos = ultimo ? `último abono ${hace(dias)}` : `no ha abonado nada en ${plural(dias, 'día', 'días')}`;
    if (p.estado.vencido > 0) return [{ ...base, grave: true, titulo: `${quien} no se ha puesto al día`, detalle: `${p.concepto ? `${p.concepto}: ` : ''}${plural(p.estado.cuotas_vencidas, 'cuota vencida', 'cuotas vencidas')}, ${pagos}`, monto: p.estado.vencido }];
    if (!p.estado.proxima && dias >= DIAS_SIN_ABONO) return [{ ...base, grave: dias >= DIAS_SIN_ABONO * 2, titulo: `${quien} le debe y no ha pagado`, detalle: `${p.concepto || 'Préstamo'}: ${pagos}`, monto: p.estado.total }];
    return [];
  });
}

/** Deudas que se pagan por aparte: si pasó el día y no hay pago anotado, o si la cuota ni siquiera cubre el interés. */
async function deDeudas(uid: number, hoyIso: string): Promise<Aviso[]> {
  const mes = mesDe(hoyIso);
  const deudas = await db.todos<Deuda>(`SELECT d.id, d.nombre, d.moneda, d.saldo, d.tasa, d.cuota, d.cargo, d.dia, d.inicio, d.en_presupuesto, d.en_planilla,
    (SELECT MAX(p.fecha) FROM deuda_pagos p WHERE p.deuda_id = d.id AND p.user_id = d.user_id AND p.extra = 0) ultimo FROM deudas d WHERE d.user_id = ? AND d.activo = 1 AND d.saldo > 0 AND d.cuota > 0`, [uid]);
  const avisos: Aviso[] = [];
  for (const d of deudas) {
    const base = { tema: 'deuda' as const, moneda: d.moneda, ruta: `/deudas/${d.id}` };
    const vence = fechaEnMes(mes, d.dia);
    const aparte = !d.en_planilla && !(d.en_presupuesto && d.moneda === 'CRC');
    if (aparte && vence < hoyIso && mesDe(d.inicio) < mes && (!d.ultimo || mesDe(d.ultimo) < mes)) avisos.push({ ...base, clave: `deuda:${d.id}`, grave: true, titulo: `No ha anotado el pago de ${d.nombre}`, detalle: `Tocaba el ${fechaCorta(vence)}`, monto: d.cuota });
    if (d.tasa > 0 && d.cuota - d.cargo <= Math.round(d.saldo * d.tasa / 1200)) avisos.push({ ...base, clave: `interes:${d.id}`, grave: true, titulo: `${d.nombre} no está bajando`, detalle: 'La cuota no alcanza ni para el interés del mes', monto: d.saldo });
  }
  // Lo que se rebaja de la planilla solo baja si se registra el salario.
  if (deudas.some((d) => d.en_planilla)) {
    const previo = sumarMeses(mes, -1);
    const salario = await db.uno<{ previo: number | null; alguno: number }>('SELECT MAX(anio = ? AND mes = ?) previo, COUNT(*) alguno FROM salarios WHERE user_id = ?', [Number(previo.slice(0, 4)), Number(previo.slice(5)), uid]);
    if (salario?.alguno && !salario.previo) avisos.push({ clave: `salario:${previo}`, tema: 'salario', grave: false, titulo: `Falta el salario de ${nombreMes(previo)}`, detalle: 'Al registrarlo se anotan los pagos que le rebajan de la planilla', monto: null, moneda: 'CRC', ruta: '/salarios' });
  }
  return avisos;
}

function deGastos(d: DatosMes): Aviso[] {
  if (!d.existe || d.cerrado) return [];
  const avisos: Aviso[] = d.partidas.filter((p) => p.sobre && p.planeado > 0 && p.real > p.planeado).map((p) => ({
    clave: `sobre:${p.id}`, tema: 'gasto', grave: false, titulo: `Se pasó del presupuesto en ${p.nombre}`, detalle: `Lleva el ${Math.round(p.real / p.planeado * 100)} % de lo previsto`, monto: p.real - p.planeado, moneda: 'CRC', ruta: `/plan/${d.mes}/${p.id}` }));
  if (d.resumen.al_cierre < 0) avisos.push({ clave: 'cierre', tema: 'gasto', grave: true, titulo: 'Este mes no le va a alcanzar', detalle: 'Con lo que falta por pagar, eso es lo que le haría falta al cierre', monto: -d.resumen.al_cierre, moneda: 'CRC', ruta: `/plan/${d.mes}` });
  return avisos;
}

/** Lo que importa hoy, primero lo grave. */
export async function avisosDe(uid: number, mes: DatosMes, ahorros: AhorroCompleto[], prestamos: PrestamoConEstado[], hoyIso = hoy()): Promise<Aviso[]> {
  const [pagos, cobros, deudas] = await Promise.all([dePagos(uid, mes, hoyIso), deCobros(uid, prestamos, hoyIso), deDeudas(uid, hoyIso)]);
  return [...pagos, ...cobros, ...deAhorros(ahorros, hoyIso), ...deudas, ...deGastos(mes)].sort((a, b) => Number(b.grave) - Number(a.grave));
}
