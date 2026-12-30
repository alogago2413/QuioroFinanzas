import type { Moneda } from './dinero.ts';
import { diaDe, diasDelMes, fechaEnMes } from './fechas.ts';
import { finDe, periodoDeFecha, periodosDe, type Periodo } from './periodos.ts';

export type TipoPartida = 'ingreso' | 'gasto' | 'ahorro' | 'deuda';
/** Partida del mes con lo ya registrado. `sobre` = gasto variable que se alimenta solo con las compras de su categoría. */
export interface Partida {
  id: number; tipo: TipoPartida; sobre: boolean; nombre: string; categoria_id: number | null;
  ref_id: number | null; planeado: number; quincena: 1 | 2; dia: number; real: number;
  /** Parte del mes en que cae, y lo registrado en cada una según su fecha. */
  periodo: number; real_en: number[];
  registros: number; hecho: boolean;
  /** Previsto solo para este mes: se ve aparte de lo fijo. */
  extra?: boolean;
}
export type EstadoPartida = 'hecho' | 'parcial' | 'atrasado' | 'pendiente' | 'excedido';
export interface SaldoDia { dia: number; saldo: number; proyectado: boolean }
export interface Pendiente { partida_id: number; nombre: string; tipo: TipoPartida; fecha: string; periodo: number; monto: number; saldo: number; atrasado: boolean }
export interface Montos { ingresos: number; gastos: number; ahorros: number; resultado: number }
/** Una parte del mes, según cómo le pagan. `acumulado`: con cuánto termina, contando lo que traía. */
export interface ResumenPeriodo extends Periodo { plan: Montos; real: Montos; entra: number; sale: number; queda: number; acumulado: number }
export interface ResumenMes {
  plan: Montos; real: Montos;
  /** Con lo que empezó el mes, y eso más lo que ya entró y salió. */
  inicial: number; en_mano: number;
  por_recibir: number; por_pagar: number; al_cierre: number; extra: number;
  periodos: ResumenPeriodo[]; pendientes: Pendiente[]; cauce: SaldoDia[];
}
/** Un registro del mes tal como se ve en el presupuesto. Sin `partida_id` es algo extra: no estaba previsto. */
export interface MovimientoPlan { id: number; tipo: 'ingreso' | 'gasto' | 'ahorro'; fecha: string; nombre: string; monto: number; moneda: Moneda; categoria_id: number | null; cuenta_id: number | null; partida_id: number | null }
/** Movimiento real del mes. `extra` = no está ligado a ninguna partida ni cae en un sobre. */
export interface MovimientoMes { fecha: string; monto: number; signo: 1 | -1; tipo: 'ingreso' | 'gasto' | 'ahorro'; extra: boolean; periodo?: number }

export function pendienteDe(p: Partida): number {
  return p.hecho ? 0 : Math.max(p.planeado - p.real, 0);
}

/** Un gasto variable se reparte parejo entre las partes del mes. */
export const parteDelPlan = (p: Partida, n: number, partes: number): number =>
  p.sobre ? Math.round(p.planeado * n / partes) - Math.round(p.planeado * (n - 1) / partes) : p.periodo === n ? p.planeado : 0;

export function estadoPartida(p: Partida, mes: string, hoy: string): EstadoPartida {
  if (p.tipo !== 'ingreso' && p.real > p.planeado) return 'excedido';
  if (pendienteDe(p) === 0 && (p.real > 0 || p.hecho)) return 'hecho';
  if (!p.sobre && fechaEnMes(mes, p.dia) < hoy) return 'atrasado';
  return p.real > 0 ? 'parcial' : 'pendiente';
}

export function resumirMes(mes: string, hoy: string, partidas: Partida[], movimientos: MovimientoMes[], cerrado = false, inicial = 0, periodos: Periodo[] = periodosDe(mes)): ResumenMes {
  const suma = <T,>(filas: T[], valor: (f: T) => number) => filas.reduce((t, f) => t + valor(f), 0);
  const esGasto = (p: Partida) => p.tipo === 'gasto' || p.tipo === 'deuda';
  const montos = (ingresos: number, gastos: number, ahorros: number): Montos => ({ ingresos, gastos, ahorros, resultado: ingresos - gastos - ahorros });
  const planDe = (valor: (p: Partida) => number) => montos(suma(partidas.filter((p) => p.tipo === 'ingreso'), valor), suma(partidas.filter(esGasto), valor), suma(partidas.filter((p) => p.tipo === 'ahorro'), valor));
  const realDe = (movs: MovimientoMes[]) => {
    const de = (tipo: MovimientoMes['tipo']) => suma(movs.filter((m) => m.tipo === tipo), (m) => (tipo === 'ingreso' ? m.monto : -m.monto) * m.signo);
    return montos(de('ingreso'), de('gasto'), de('ahorro'));
  };
  const plan = planDe((p) => p.planeado);
  const real = realDe(movimientos);
  const enMano = inicial + real.resultado;

  // Lo pendiente, por fecha. Un sobre se reparte entre las partes del mes que faltan.
  const abiertos: Omit<Pendiente, 'saldo'>[] = [];
  if (!cerrado) {
    for (const p of partidas) {
      const falta = pendienteDe(p);
      if (falta <= 0) continue;
      const base = { partida_id: p.id, nombre: p.nombre, tipo: p.tipo };
      if (p.sobre) {
        let resto = falta;
        let usado = 0; // lo gastado y lo ya repartido hasta esa parte
        for (const x of periodos) {
          usado += p.real_en[x.n - 1] ?? 0;
          const ultimo = x.n === periodos.length;
          if (!ultimo && hoy > finDe(mes, x)) continue;
          const monto = ultimo ? resto : Math.min(Math.max(Math.round(p.planeado * x.n / periodos.length) - usado, 0), resto);
          if (monto) abiertos.push({ ...base, periodo: x.n, fecha: finDe(mes, x), monto, atrasado: false });
          resto -= monto;
          usado += monto;
        }
      } else {
        const fecha = fechaEnMes(mes, p.dia);
        abiertos.push({ ...base, periodo: p.periodo, fecha, monto: falta, atrasado: fecha < hoy });
      }
    }
  }
  abiertos.sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.tipo === 'ingreso' ? -1 : 1) - (b.tipo === 'ingreso' ? -1 : 1));
  let corrido = enMano;
  const pendientes = abiertos.map((p) => ({ ...p, saldo: (corrido += p.tipo === 'ingreso' ? p.monto : -p.monto) }));
  const porRecibir = suma(pendientes.filter((p) => p.tipo === 'ingreso'), (p) => p.monto);
  const porPagar = suma(pendientes.filter((p) => p.tipo !== 'ingreso'), (p) => p.monto);

  // Lo pagado cuenta en la parte del mes de su línea, aunque se pagara otro día; lo demás, por su fecha.
  let acumulado = inicial;
  const porPeriodo = periodos.map((x): ResumenPeriodo => {
    const suyo = realDe(movimientos.filter((m) => (m.periodo ?? periodoDeFecha(periodos, mes, m.fecha)) === x.n));
    const pend = pendientes.filter((p) => p.periodo === x.n);
    const entra = suyo.ingresos + suma(pend.filter((p) => p.tipo === 'ingreso'), (p) => p.monto);
    const sale = suyo.gastos + suyo.ahorros + suma(pend.filter((p) => p.tipo !== 'ingreso'), (p) => p.monto);
    acumulado += entra - sale;
    return { ...x, plan: planDe((p) => parteDelPlan(p, x.n, periodos.length)), real: suyo, entra, sale, queda: entra - sale, acumulado };
  });

  // El cauce: saldo acumulado por día; real hasta hoy y proyectado después.
  const total = diasDelMes(mes);
  const limite = cerrado || mes < hoy.slice(0, 7) ? total : mes > hoy.slice(0, 7) ? 0 : diaDe(hoy);
  const cauce: SaldoDia[] = [];
  let saldo = inicial;
  for (let dia = 1; dia <= total; dia += 1) {
    const fecha = fechaEnMes(mes, dia);
    saldo += suma(movimientos.filter((m) => m.fecha === fecha || (dia === 1 && m.fecha < fecha) || (dia === total && m.fecha > fecha)), (m) => m.monto * m.signo);
    // Lo atrasado se espera para hoy; el resto, en su fecha.
    if (dia >= limite) {
      saldo += suma(pendientes.filter((p) => (p.fecha === fecha && dia > limite) || (dia === Math.min(limite + 1, total) && p.fecha <= fechaEnMes(mes, limite) && limite > 0)), (p) => p.tipo === 'ingreso' ? p.monto : -p.monto);
    }
    cauce.push({ dia, saldo, proyectado: dia > limite });
  }
  return {
    plan, real, inicial, en_mano: enMano, por_recibir: porRecibir, por_pagar: porPagar, al_cierre: enMano + porRecibir - porPagar,
    extra: suma(movimientos.filter((m) => m.extra && m.tipo === 'gasto'), (m) => -m.monto * m.signo),
    periodos: porPeriodo, pendientes, cauce,
  };
}
