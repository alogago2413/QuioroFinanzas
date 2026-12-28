import type { Moneda } from '../shared/dinero.ts';
import { hoy } from '../shared/fechas.ts';
import { estadoPrestamo, type AbonoBase, type Condiciones, type EstadoPrestamo } from '../shared/prestamos.ts';
import { db } from './db.ts';

export interface Deudor { id: number; nombre: string; cedula: string; correo: string; telefono: string; direccion: string; estado_civil: string; ocupacion: string; nota: string; activo: number }
export interface Prestamo extends Condiciones {
  id: number; deudor_id: number; concepto: string; moneda: Moneda; recordar: number; dias_aviso: number; insistir: number; activo: number; nota: string;
}
export interface Abono extends AbonoBase { prestamo_id: number; medio: string; nota: string }
export interface PrestamoConEstado extends Prestamo { abonos: Abono[]; estado: EstadoPrestamo }

/** Los préstamos de la persona, con sus abonos y cómo está cada uno a la fecha. */
export async function prestamosDe(uid: number, al = hoy()): Promise<PrestamoConEstado[]> {
  const [prestamos, abonos] = await Promise.all([
    db.todos<Prestamo>('SELECT * FROM prestamos WHERE user_id = ? ORDER BY activo DESC, inicio DESC, id DESC', [uid]),
    db.todos<Abono>('SELECT id, prestamo_id, fecha, monto, cuota, medio, nota FROM prestamo_abonos WHERE user_id = ? ORDER BY fecha DESC, id DESC', [uid]),
  ]);
  return prestamos.map((p) => { const suyos = abonos.filter((a) => a.prestamo_id === p.id); return { ...p, abonos: suyos, estado: estadoPrestamo(p, suyos, al) }; });
}
export const saldosPrestados = async (uid: number): Promise<{ moneda: Moneda; saldo: number }[]> =>
  (await prestamosDe(uid)).filter((p) => p.activo).map((p) => ({ moneda: p.moneda, saldo: p.estado.total }));

/** Datos de quien presta: salen en los documentos y en los correos. */
export interface Prestamista { cedula: string; telefono: string; direccion: string; estado_civil: string; ocupacion: string; trabajo: string; lugar: string; como_pagar: string }
const VACIO: Prestamista = { cedula: '', telefono: '', direccion: '', estado_civil: '', ocupacion: '', trabajo: '', lugar: 'San José', como_pagar: '' };
export async function leerPrestamista(uid: number): Promise<Prestamista> {
  const fila = await db.uno<{ valor: string }>("SELECT valor FROM ajustes_usuario WHERE user_id = ? AND clave = 'prestamista'", [uid]);
  return { ...VACIO, ...(fila ? JSON.parse(fila.valor) as Partial<Prestamista> : {}) };
}
export async function guardarPrestamista(uid: number, p: Prestamista): Promise<void> {
  await db.correr("INSERT INTO ajustes_usuario (user_id, clave, valor) VALUES (?, 'prestamista', ?) ON CONFLICT(user_id, clave) DO UPDATE SET valor = excluded.valor", [uid, JSON.stringify(p)]);
}
