import { diaMandaQuincena, QUINCENAS, type Campo, type Valores } from './ui/base.tsx';

/** Un gasto se paga en la I quincena, en la II o la mitad en cada una. */
export const LAS_DOS = 3;
const dos = (v: Valores) => !v.sobre && v.quincena === LAS_DOS;
const una = (v: Valores) => !v.sobre && v.quincena !== LAS_DOS;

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
