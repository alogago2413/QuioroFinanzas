import { diaDe, diasDelMes, fechaEnMes } from './fechas.ts';

export type TipoPartida = 'ingreso' | 'gasto' | 'ahorro' | 'deuda';
/** Partida del mes con lo ya registrado. `sobre` = gasto variable que se alimenta solo con las compras de su categoría. */
export interface Partida {
  id: number; tipo: TipoPartida; sobre: boolean; nombre: string; categoria_id: number | null;
  ref_id: number | null; planeado: number; quincena: 1 | 2; dia: number; real: number; real_q1: number;
  registros: number; hecho: boolean;
}
export type EstadoPartida = 'hecho' | 'parcial' | 'atrasado' | 'pendiente' | 'excedido';
export interface SaldoDia { dia: number; saldo: number; proyectado: boolean }
export interface Pendiente { partida_id: number; nombre: string; tipo: TipoPartida; fecha: string; monto: number; saldo: number; atrasado: boolean }
export interface ResumenQuincena { entra: number; entro: number; sale: number; salio: number; por_entrar: number; por_salir: number; queda: number }
export interface ResumenMes {
  plan: { ingresos: number; gastos: number; ahorros: number; resultado: number };
  real: { ingresos: number; gastos: number; ahorros: number; resultado: number };
  /** Con lo que empezó el mes, y eso más lo que ya entró y salió. */
  inicial: number; en_mano: number;
  por_recibir: number; por_pagar: number; al_cierre: number; extra: number;
  quincenas: [ResumenQuincena, ResumenQuincena]; pendientes: Pendiente[]; cauce: SaldoDia[];
}
/** Un registro del mes tal como se ve en el presupuesto. Sin `partida_id` es algo extra: no estaba previsto. */
export interface MovimientoPlan { id: number; tipo: 'ingreso' | 'gasto' | 'ahorro'; fecha: string; nombre: string; monto: number; categoria_id: number | null; cuenta_id: number | null; partida_id: number | null }
/** Movimiento real del mes. `extra` = no está ligado a ninguna partida ni cae en un sobre. */
export interface MovimientoMes { fecha: string; monto: number; signo: 1 | -1; tipo: 'ingreso' | 'gasto' | 'ahorro'; extra: boolean }

export function pendienteDe(p: Partida): number {
  return p.hecho ? 0 : Math.max(p.planeado - p.real, 0);
}

export function estadoPartida(p: Partida, mes: string, hoy: string): EstadoPartida {
  if (p.tipo !== 'ingreso' && p.real > p.planeado) return 'excedido';
  if (pendienteDe(p) === 0 && (p.real > 0 || p.hecho)) return 'hecho';
  if (!p.sobre && fechaEnMes(mes, p.dia) < hoy) return 'atrasado';
  return p.real > 0 ? 'parcial' : 'pendiente';
}

export function resumirMes(mes: string, hoy: string, partidas: Partida[], movimientos: MovimientoMes[], cerrado = false, inicial = 0): ResumenMes {
  const suma = <T,>(filas: T[], valor: (f: T) => number) => filas.reduce((t, f) => t + valor(f), 0);
  const esGasto = (p: Partida) => p.tipo === 'gasto' || p.tipo === 'deuda';
  const plan = {
    ingresos: suma(partidas.filter((p) => p.tipo === 'ingreso'), (p) => p.planeado),
    gastos: suma(partidas.filter(esGasto), (p) => p.planeado),
    ahorros: suma(partidas.filter((p) => p.tipo === 'ahorro'), (p) => p.planeado),
    resultado: 0,
  };
  plan.resultado = plan.ingresos - plan.gastos - plan.ahorros;
  const realDe = (tipo: MovimientoMes['tipo']) => suma(movimientos.filter((m) => m.tipo === tipo), (m) => m.tipo === 'ingreso' ? m.monto * m.signo : -m.monto * m.signo);
  const real = { ingresos: realDe('ingreso'), gastos: realDe('gasto'), ahorros: realDe('ahorro'), resultado: 0 };
  real.resultado = real.ingresos - real.gastos - real.ahorros;
  const enMano = inicial + real.resultado;

  // Lo pendiente, por fecha. Un sobre se reparte entre las quincenas que faltan.
  const pasoMitad = hoy > fechaEnMes(mes, 15);
  const abiertos: Omit<Pendiente, 'saldo'>[] = [];
  if (!cerrado) {
    for (const p of partidas) {
      const falta = pendienteDe(p);
      if (falta <= 0) continue;
      const base = { partida_id: p.id, nombre: p.nombre, tipo: p.tipo };
      if (p.sobre) {
        const enPrimera = pasoMitad ? 0 : Math.min(Math.max(Math.round(p.planeado / 2) - p.real_q1, 0), falta);
        if (enPrimera) abiertos.push({ ...base, fecha: fechaEnMes(mes, 15), monto: enPrimera, atrasado: false });
        if (falta - enPrimera) abiertos.push({ ...base, fecha: fechaEnMes(mes, 31), monto: falta - enPrimera, atrasado: false });
      } else {
        const fecha = fechaEnMes(mes, p.dia);
        abiertos.push({ ...base, fecha, monto: falta, atrasado: fecha < hoy });
      }
    }
  }
  abiertos.sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.tipo === 'ingreso' ? -1 : 1) - (b.tipo === 'ingreso' ? -1 : 1));
  let corrido = enMano;
  const pendientes = abiertos.map((p) => ({ ...p, saldo: (corrido += p.tipo === 'ingreso' ? p.monto : -p.monto) }));
  const porRecibir = suma(pendientes.filter((p) => p.tipo === 'ingreso'), (p) => p.monto);
  const porPagar = suma(pendientes.filter((p) => p.tipo !== 'ingreso'), (p) => p.monto);

  const quincenaDe = new Map(partidas.map((p) => [p.id, p.sobre ? null : p.quincena]));
  const quincena = (q: 1 | 2): ResumenQuincena => {
    const enQ = (fecha: string) => (diaDe(fecha) <= 15 ? 1 : 2) === q;
    const mov = movimientos.filter((m) => enQ(m.fecha));
    const pend = pendientes.filter((p) => (quincenaDe.get(p.partida_id) ?? (enQ(p.fecha) ? q : 0)) === q);
    const entro = suma(mov.filter((m) => m.tipo === 'ingreso'), (m) => m.monto * m.signo);
    const salio = suma(mov.filter((m) => m.tipo !== 'ingreso'), (m) => -m.monto * m.signo);
    const porEntrar = suma(pend.filter((p) => p.tipo === 'ingreso'), (p) => p.monto);
    const porSalir = suma(pend.filter((p) => p.tipo !== 'ingreso'), (p) => p.monto);
    return { entra: entro + porEntrar, entro, sale: salio + porSalir, salio, por_entrar: porEntrar, por_salir: porSalir, queda: entro + porEntrar - salio - porSalir };
  };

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
    quincenas: [quincena(1), quincena(2)], pendientes, cauce,
  };
}
