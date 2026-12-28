import { fechaEnMes, mesDe, mesesEntre, sumarDias } from './fechas.ts';

export type Frecuencia = 'mensual' | 'quincenal' | 'bisemanal' | 'semanal';
export interface PlanAhorro {
  cuota: number; frecuencia: Frecuencia; dia1: number; dia2: number; inicio: string; fin: string;
}
export interface Cuota { numero: number; fecha: string; mes: string; planeado: number; pagado: number }

/** Calendario de cuotas entre inicio y fin. */
export function calendarioAhorro(plan: PlanAhorro): Cuota[] {
  if (!plan.inicio || !plan.fin || plan.fin < plan.inicio) return [];
  const fechas = new Set<string>();
  if (plan.frecuencia === 'semanal' || plan.frecuencia === 'bisemanal') {
    const paso = plan.frecuencia === 'semanal' ? 7 : 14;
    for (let f = plan.inicio; f <= plan.fin && fechas.size < 2000; f = sumarDias(f, paso)) fechas.add(f);
  } else {
    const dias = plan.frecuencia === 'quincenal' ? [plan.dia1, plan.dia2] : [plan.dia1];
    for (const mes of mesesEntre(mesDe(plan.inicio), mesDe(plan.fin))) {
      for (const dia of dias) {
        const fecha = fechaEnMes(mes, dia);
        if (fecha >= plan.inicio && fecha <= plan.fin) fechas.add(fecha);
      }
    }
  }
  return [...fechas].sort().map((fecha, i) => ({
    numero: i + 1, fecha, mes: mesDe(fecha), planeado: plan.cuota, pagado: 0,
  }));
}

/** Reparte los depósitos con fecha de cuota sobre el calendario. Los abonos libres solo suben el saldo. */
export function aplicarDepositos(cuotas: Cuota[], movimientos: { monto: number; fecha_cuota: string | null }[]): Cuota[] {
  const pagado = new Map<string, number>();
  for (const m of movimientos) {
    if (m.monto > 0 && m.fecha_cuota) pagado.set(m.fecha_cuota, (pagado.get(m.fecha_cuota) ?? 0) + m.monto);
  }
  return cuotas.map((c) => ({ ...c, pagado: Math.min(pagado.get(c.fecha) ?? 0, c.planeado) }));
}
