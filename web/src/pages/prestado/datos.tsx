import type { Moneda } from '../../../../shared/dinero.ts';
import type { AbonoBase, Condiciones, EstadoPrestamo } from '../../../../shared/prestamos.ts';
import { fechaCorta, fechaLarga, hoy } from '../../../../shared/fechas.ts';
import type { Tasa } from '../../tipos.ts';

export interface Deudor { id: number; nombre: string; cedula: string; correo: string; telefono: string; direccion: string; estado_civil: string; ocupacion: string; nota: string; activo: number }
export interface Abono extends AbonoBase { medio: string; nota: string }
export interface Prestamo extends Condiciones {
  id: number; deudor_id: number; concepto: string; moneda: Moneda; recordar: number; dias_aviso: number; insistir: number; activo: number; nota: string; abonos: Abono[]; estado: EstadoPrestamo;
}
export interface Prestamista { cedula: string; telefono: string; direccion: string; estado_civil: string; ocupacion: string; lugar: string; como_pagar: string }
export interface CorreoEnviado { id: number; deudor_id: number; creado: string; tipo: 'recordatorio' | 'estado' | 'comprobante'; asunto: string; para: string }
export interface DatosPrestado { deudores: Deudor[]; prestamos: Prestamo[]; correos: CorreoEnviado[]; prestamista: Prestamista; correo_listo: boolean }

export const pendiente = (p: Prestamo) => Boolean(p.activo) && p.estado.total > 0;
/** Lo que le deben, en colones, con el precio de compra de cada moneda. */
export const enColones = (monto: number, m: Moneda, tasas: Tasa[] | undefined) => Math.round(monto * (m === 'CRC' ? 1 : tasas?.find((t) => t.moneda === m)?.compra ?? 0));

export const MEDIOS = ['SINPE Móvil', 'Transferencia', 'Efectivo', 'Depósito', 'Otro'];
/** Abre WhatsApp con el mensaje escrito; la persona lo revisa y lo envía. Sin teléfono, WhatsApp pregunta a quién. */
export function enlaceWhatsApp(telefono: string, mensaje: string): string {
  const n = telefono.replace(/\D/g, '');
  return `https://wa.me/${n.length === 8 ? `506${n}` : n.length > 9 ? n : ''}?text=${encodeURIComponent(mensaje)}`;
}

export function EstadoChip({ p }: { p: Prestamo }) {
  const { estado: e } = p;
  if (e.total === 0) return <span className="estado" data-estado="hecho">Pagado</span>;
  if (e.vencido) return <span className="estado" data-estado="atrasado">Atrasado {e.dias_atraso} {e.dias_atraso === 1 ? 'día' : 'días'}</span>;
  if (e.proxima) return <span className="estado">{e.proxima.fecha === hoy() ? 'Paga hoy' : `Paga el ${fechaCorta(e.proxima.fecha)}`}</span>;
  return <span className="estado">Sin fecha fija</span>;
}
export const cuandoLargo = (f: string) => (f === hoy() ? 'Hoy' : fechaLarga(f));
export const AVISOS: [number, string][] = [[0, 'Solo el día que vence'], [1, '1 día antes y el día que vence'], [2, '2 días antes y el día que vence'], [3, '3 días antes y el día que vence'], [5, '5 días antes y el día que vence'], [7, 'Una semana antes y el día que vence']];
export const INSISTIR: [number, string][] = [[0, 'No insistir'], [1, 'Cada día'], [3, 'Cada 3 días'], [7, 'Cada semana'], [15, 'Cada 15 días'], [30, 'Cada 30 días']];
