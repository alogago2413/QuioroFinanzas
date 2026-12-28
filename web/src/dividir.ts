import { hoy, mesDe } from '../../shared/fechas.ts';
import { PAGO_USUAL, periodosDe, porSemanas, type Pago } from '../../shared/periodos.ts';
import { usar } from './api.ts';
import type { GastoFijo, Ingreso, Perfil } from './tipos.ts';
import { diaMandaQuincena, QUINCENAS, type Campo, type Valores } from './ui/base.tsx';

export const usarPago = (): Pago => usar<Perfil>('/perfil').data?.pago ?? PAGO_USUAL;
export const PAGO_ES = { semanal: 'semana', bisemanal: 'dos semanas', quincenal: 'quincena', mensual: 'mes' } as const;
/** Cuántas veces le pagan este mes. */
export const pagosAlMes = (pago: Pago): number => (pago.forma === 'mensual' ? 1 : periodosDe(mesDe(hoy()), pago).length);

/** Un gasto se paga en la I quincena, en la II o la mitad en cada una. */
export const LAS_DOS = 3;
const dos = (v: Valores) => !v.sobre && v.quincena === LAS_DOS;
const una = (v: Valores) => !v.sobre && v.quincena !== LAS_DOS;

/** Cuándo se paga o se recibe, según cómo le pagan a la persona. `puede`: si admite repartirse en varias fechas. */
export function camposCuando({ forma }: Pago, que: 'ingreso' | 'gasto', puede = true): Campo[] {
  const e = que === 'gasto' ? '¿Cuándo lo paga?' : '¿Cuándo lo recibe?';
  if (forma === 'quincenal' && que === 'gasto') return camposDividir(puede);
  if (forma === 'quincenal') return [
    { n: 'quincena', e, t: 'segmento', op: puede ? [...QUINCENAS, [LAS_DOS, 'En las dos']] : QUINCENAS, ayuda: (v) => (dos(v) ? 'Este monto le llega el 15 y otra vez el último día del mes.' : undefined) },
    { n: 'dia', e: 'Día en que llega', t: 'dia', si: una }];
  const enCadaPago = (v: Valores) => puede && porSemanas(forma) && Boolean(v.cada_pago);
  return [
    ...(puede && porSemanas(forma) ? [{ n: 'cada_pago', e, t: 'segmento', op: [[0, 'Una vez al mes'], [1, forma === 'semanal' ? 'Cada semana' : 'Cada dos semanas']], si: (v) => !v.sobre, ayuda: (v) => (v.cada_pago ? `El monto es por cada vez. En el presupuesto sale una línea por cada día ${que === 'gasto' ? 'en que le pagan' : 'de pago'}.` : undefined) } satisfies Campo] : []),
    { n: 'dia', e: que === 'gasto' ? 'Día de pago' : 'Día en que llega', t: 'dia', si: (v) => !v.sobre && !enCadaPago(v) }];
}
/** Un ingreso o gasto guardado, como se muestra en el formulario. */
export function alAbrir(x: Ingreso | GastoFijo, { forma }: Pago): Valores {
  const g = 'monto2' in x ? x : null;
  if (g?.monto2) {
    const total = { monto: g.monto + g.monto2 };
    return forma === 'quincenal' ? { ...total, quincena: LAS_DOS, primera: g.monto, segunda: g.monto2, dia2: g.dia2 || 30 } : total;
  }
  if (forma !== 'quincenal' || !x.cada_pago || g?.sobre) return {};
  return g ? { quincena: LAS_DOS, monto: g.monto * 2, primera: g.monto, segunda: g.monto, dia: 15, dia2: 31, cada_pago: 0 } : { quincena: LAS_DOS };
}
/** La fecha de un ingreso fijo, como se guarda. */
export const fechaIngreso = (v: Valores, { forma }: Pago) => {
  const cada = forma === 'quincenal' ? v.quincena === LAS_DOS : Boolean(v.cada_pago);
  return { cada_pago: cada, quincena: Number(v.dia) <= 15 && v.quincena !== 2 || v.quincena === LAS_DOS ? 1 : 2, dia: Number(v.dia) || 15 };
};

export const camposDividir = (puede = true): Campo[] => [
  { n: 'quincena', e: '¿Cuándo lo paga?', t: 'segmento', op: puede ? [...QUINCENAS, [LAS_DOS, 'En las dos']] : QUINCENAS, si: (v) => !v.sobre, ayuda: (v) => (dos(v) ? 'Se divide a la mitad. Si no paga lo mismo en cada una, cambie el monto aquí abajo.' : undefined) },
  { n: 'dia', e: 'Día de pago', t: 'dia', si: una },
  { n: 'primera', e: 'En la I quincena', t: 'monto', media: true, si: dos }, { n: 'dia', e: 'Día, del 1 al 15', t: 'dia', max: 15, media: true, si: dos },
  { n: 'segunda', e: 'En la II quincena', t: 'monto', media: true, si: dos }, { n: 'dia2', e: 'Día, del 16 al 31', t: 'dia', min: 16, media: true, si: dos },
];
/** Mantiene iguales el total y la suma de las dos partes. `total` es el campo que lleva el monto. */
export const alDividir = (total: string) => (v: Valores, n: string): Valores => {
  if (v.quincena !== LAS_DOS) return n === 'quincena' && Number(v.dia2) > 15 && v.quincena === 2 && Number(v.dia) <= 15 ? { ...v, dia: v.dia2 } : diaMandaQuincena(v, n);
  const monto = Number(v[total]) || 0;
  const mitad = { primera: Math.ceil(monto / 2), segunda: Math.floor(monto / 2) };
  if (n === 'quincena') return { ...v, ...mitad, dia: Number(v.dia) >= 1 && Number(v.dia) <= 15 ? v.dia : 15, dia2: Number(v.dia2) > 15 ? v.dia2 : Number(v.dia) > 15 ? v.dia : 30 };
  if (n === total) return { ...v, ...mitad };
  if (n === 'primera' || n === 'segunda') {
    const esta = Number(v[n]);
    return { ...v, [total]: Math.max(monto, esta), [n === 'primera' ? 'segunda' : 'primera']: Math.max(0, monto - esta) };
  }
  return v;
};
/** Lo que se guarda. Si una de las partes quedó en cero, es un solo pago. */
export const partes = (v: Valores, total: string): { monto: number; quincena: number; dia: number; monto2: number; dia2: number } => {
  const uno = { monto: Number(v[total]), quincena: Number(v.quincena), dia: Number(v.dia), monto2: 0, dia2: 0 };
  if (v.sobre) return { ...uno, quincena: uno.quincena === 2 ? 2 : 1 };
  if (!dos(v)) return uno;
  if (!v.segunda) return { ...uno, quincena: 1 };
  if (!v.primera) return { ...uno, quincena: 2, dia: Number(v.dia2) };
  return { monto: Number(v.primera), quincena: 1, dia: Number(v.dia), monto2: Number(v.segunda), dia2: Number(v.dia2) };
};
