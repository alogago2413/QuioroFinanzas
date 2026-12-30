import { diaDe, diasDelMes, fechaEnMes, mesDe, sumarDias, sumarMeses } from './fechas.ts';

/** Cómo le pagan a la persona. De ahí salen las partes en que se divide cada mes. */
export type FormaPago = 'mensual' | 'quincenal' | 'bisemanal' | 'semanal';
export const FORMAS: [FormaPago, string][] = [['semanal', 'Semanal'], ['bisemanal', 'Bisemanal'], ['quincenal', 'Quincenal'], ['mensual', 'Mensual']];
/** `fecha`: un día de pago cualquiera. Solo hace falta si le pagan cada semana o cada dos. */
export interface Pago { forma: FormaPago; fecha: string }
export const PAGO_USUAL: Pago = { forma: 'quincenal', fecha: '' };
/** Días del mes que abarca y día en que se recibe el pago. */
export interface Periodo { n: number; nombre: string; desde: number; hasta: number; paga: number }

export const porSemanas = (forma: FormaPago): boolean => forma === 'semanal' || forma === 'bisemanal';
const DIA_MS = 86_400_000;

/** Con pago por semanas, cada parte va de un día de pago al siguiente; lo anterior al primero queda en la primera. */
export function periodosDe(mes: string, { forma, fecha }: Pago = PAGO_USUAL): Periodo[] {
  const fin = diasDelMes(mes);
  if (forma === 'mensual') return [{ n: 1, nombre: 'Todo el mes', desde: 1, hasta: fin, paga: fin }];
  if (!porSemanas(forma) || !fecha) return [{ n: 1, nombre: 'I quincena', desde: 1, hasta: 15, paga: 15 }, { n: 2, nombre: 'II quincena', desde: 16, hasta: fin, paga: fin }];
  const paso = forma === 'semanal' ? 7 : 14;
  const lejos = Math.round((Date.parse(`${mes}-01T00:00:00Z`) - Date.parse(`${fecha}T00:00:00Z`)) / DIA_MS);
  const pagos: number[] = [];
  for (let d = sumarDias(fecha, Math.ceil(lejos / paso) * paso); mesDe(d) === mes; d = sumarDias(d, paso)) pagos.push(diaDe(d));
  return pagos.map((paga, i) => ({ n: i + 1, nombre: `${forma === 'semanal' ? 'Semana' : 'Bisemana'} ${i + 1}`, desde: i ? paga : 1, hasta: (pagos[i + 1] ?? fin + 1) - 1, paga }));
}
export const periodoDelDia = (periodos: Periodo[], dia: number): number => (periodos.find((p) => dia <= p.hasta) ?? periodos.at(-1)!).n;
/** Una fecha de otro mes cuenta en el extremo más cercano. */
export const periodoDeFecha = (periodos: Periodo[], mes: string, fecha: string): number =>
  mesDe(fecha) < mes ? 1 : mesDe(fecha) > mes ? periodos.length : periodoDelDia(periodos, diaDe(fecha));

/** Cuándo llega el neto de un salario. Por quincenas manda el adelanto; si no, se reparte igual entre los pagos del mes. */
export function pagosDeSalario(s: { neto: number; primera: number; segunda: number; fecha_pago: string }, mes: string, pago: Pago): { nombre: string; dia: number; monto: number }[] {
  const periodos = periodosDe(mes, pago);
  if (periodos.length === 1) return [{ nombre: '', dia: diaDe(s.fecha_pago), monto: s.neto }];
  if (!porSemanas(pago.forma)) return [{ nombre: 'I quincena', dia: 15, monto: s.primera }, { nombre: 'II quincena', dia: Math.max(diaDe(s.fecha_pago), 16), monto: s.segunda }];
  return periodos.map((p, i) => ({ nombre: p.nombre, dia: p.paga, monto: Math.round(s.neto * (i + 1) / periodos.length) - Math.round(s.neto * i / periodos.length) }));
}
/** Cada cuántos meses se paga un gasto fijo. */
export const CADA_MESES: [number, string][] = [[1, 'Mensual'], [2, 'Bimestral, cada 2 meses'], [3, 'Trimestral, cada 3 meses'], [6, 'Semestral, cada 6 meses'], [12, 'Anual, una vez al año']];
/** `desde` es un mes en que se paga: de ahí en adelante se cuentan los demás. Los mensuales no lo usan. */
export interface Repeticion { cada_meses?: number; desde?: string }
const numeroDe = (mes: string): number => Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7));
export function tocaEn({ cada_meses: cada = 1, desde = '' }: Repeticion, mes: string): boolean {
  return cada <= 1 || (desde !== '' && mes >= desde && (numeroDe(mes) - numeroDe(desde)) % cada === 0);
}
/** El primer mes en que toca, contando desde `mes`. */
export function proximoMes(x: Repeticion, mes: string): string {
  const cada = x.cada_meses ?? 1;
  if (cada <= 1 || !x.desde) return mes;
  return mes <= x.desde ? x.desde : sumarMeses(x.desde, Math.ceil((numeroDe(mes) - numeroDe(x.desde)) / cada) * cada);
}
export const finDe = (mes: string, p: Periodo): string => fechaEnMes(mes, p.hasta);
