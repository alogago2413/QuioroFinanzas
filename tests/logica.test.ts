import { describe, expect, it } from 'vitest';
import { calendarioAhorro, aplicarDepositos } from '../shared/ahorros.ts';
import { formatoDinero, leerMonto } from '../shared/dinero.ts';
import { esFecha, fechaEnMes, hoy, sumarMeses } from '../shared/fechas.ts';
import { pagosDeSalario, periodosDe, proximoMes, tocaEn } from '../shared/periodos.ts';
import { estadoPartida, resumirMes, type Partida } from '../shared/presupuesto.ts';

describe('montos', () => {
  it.each([
    ['₡12.500,00', 1250000, 'CRC'], ['₡12,500.00', 1250000, 'CRC'], ['CRC 12 500,50', 1250050, 'CRC'], ['$8.99', 899, 'USD'], ['8,99 €', 899, 'EUR'],
    ['₡12.500', 1250000, 'CRC'], ['1.234.567', 123456700, null], ['1,234,567.89', 123456789, null], ['3500', 350000, null], ['-₡2.000,00', -200000, 'CRC'],
    ['₡\u00a01\u202f500', 150000, 'CRC'], ['12.5', 1250, null], ['US$ 1,000', 100000, 'USD'],
  ])('lee %s', (texto, centimos, moneda) => expect(leerMonto(texto)).toEqual({ centimos, moneda }));
  it.each(['', 'gratis', '10 de 20', null, undefined, {}, NaN])('rechaza %s', (x) => expect(leerMonto(x)).toBeNull());
  it('formatea', () => {
    expect(formatoDinero(1250050)).toBe('₡12\u00a0500,50');
    expect(formatoDinero(69424000)).toBe('₡694\u00a0240,00');
    expect(formatoDinero(-899, 'USD')).toBe('−$8,99');
  });
});

describe('fechas', () => {
  it('respeta fin de mes y cambio de año', () => {
    expect(fechaEnMes('2026-02', 31)).toBe('2026-02-28');
    expect(sumarMeses('2026-01', -1)).toBe('2025-12');
    expect(esFecha('2026-02-30')).toBe(false);
  });
  it('usa la hora de Costa Rica', () => expect(hoy(new Date('2026-12-25T03:00:00Z'))).toBe('2026-12-24'));
});

it('ahorro quincenal: calendario y cuotas pagadas', () => {
  const cuotas = calendarioAhorro({ cuota: 5000, frecuencia: 'quincenal', dia1: 14, dia2: 30, inicio: '2026-01-15', fin: '2026-03-31' });
  expect(cuotas.map((c) => c.fecha)).toEqual(['2026-01-30', '2026-02-14', '2026-02-28', '2026-03-14', '2026-03-30']);
  expect(aplicarDepositos(cuotas, [{ monto: 9000, fecha_cuota: '2026-01-30' }, { monto: 100, fecha_cuota: null }]).map((c) => c.pagado)).toEqual([5000, 0, 0, 0, 0]);
});

describe('resumen del mes', () => {
  const p = (x: Partial<Partida>): Partida => ({ id: 1, tipo: 'gasto', sobre: false, nombre: '', categoria_id: null, ref_id: null, planeado: 0, quincena: 1, dia: 1, real: 0, periodo: 1, real_en: [0, 0], registros: 0, hecho: false, ...x });
  const partidas = [
    p({ id: 1, tipo: 'ingreso', planeado: 100000, dia: 15, real: 100000, hecho: true }),
    p({ id: 2, tipo: 'ingreso', planeado: 80000, dia: 30, quincena: 2, periodo: 2 }),
    p({ id: 3, planeado: 30000, dia: 5 }),
    p({ id: 4, planeado: 40000, sobre: true, categoria_id: 9, real: 25000, real_en: [25000, 0] }),
    p({ id: 5, tipo: 'ahorro', planeado: 10000, dia: 28, quincena: 2, periodo: 2 }),
  ];
  const movs = [
    { fecha: '2026-06-15', monto: 100000, signo: 1 as const, tipo: 'ingreso' as const, extra: false },
    { fecha: '2026-06-10', monto: 25000, signo: -1 as const, tipo: 'gasto' as const, extra: false },
    { fecha: '2026-06-16', monto: 7000, signo: -1 as const, tipo: 'gasto' as const, extra: true },
  ];
  const r = resumirMes('2026-06', '2026-06-20', partidas, movs);
  it('cuadra lo real, lo pendiente y el cierre', () => {
    expect(r.real.resultado).toBe(68000);
    expect(r.por_recibir).toBe(80000);
    expect(r.por_pagar).toBe(30000 + 15000 + 10000);
    expect(r.al_cierre).toBe(93000);
    expect(r.extra).toBe(7000);
    expect(r.pendientes.at(-1)!.saldo).toBe(r.al_cierre);
    expect(r.periodos.reduce((t, q) => t + q.queda, 0)).toBe(r.al_cierre);
  });
  it('el cauce termina en el cierre y pasa por el saldo de hoy', () => {
    expect(r.cauce).toHaveLength(30);
    expect(r.cauce[19]).toEqual({ dia: 20, saldo: 68000, proyectado: false });
    expect(r.cauce.at(-1)!.saldo).toBe(r.al_cierre);
  });
  it.each(['2026-05-10', '2026-06-01', '2026-06-29', '2026-06-30', '2026-07-08'])('cierre consistente visto el %s', (dia) => {
    const x = resumirMes('2026-06', dia, partidas, movs);
    expect(x.cauce.at(-1)!.saldo).toBe(x.al_cierre);
    expect(x.periodos.reduce((t, q) => t + q.queda, 0)).toBe(x.al_cierre);
  });
  it('cerrado: lo pendiente ya no cuenta', () => expect(resumirMes('2026-06', '2026-07-08', partidas, movs, true).al_cierre).toBe(68000));
  it('el saldo inicial mueve lo que hay en mano, el cierre y el cauce', () => {
    const x = resumirMes('2026-06', '2026-06-20', partidas, movs, false, 50000);
    expect([x.en_mano, x.al_cierre, x.real.resultado]).toEqual([118000, 143000, 68000]);
    expect(x.cauce.at(-1)!.saldo).toBe(143000);
    expect(x.pendientes.at(-1)!.saldo).toBe(143000);
  });
  it('estados', () => {
    expect(partidas.map((x) => estadoPartida(x, '2026-06', '2026-06-20'))).toEqual(['hecho', 'pendiente', 'atrasado', 'parcial', 'pendiente']);
    expect(estadoPartida(p({ planeado: 10, real: 12 }), '2026-06', '2026-06-20')).toBe('excedido');
  });
});

describe('cómo le pagan', () => {
  const dias = (mes: string, forma: 'semanal' | 'bisemanal' | 'quincenal' | 'mensual', fecha = '') => periodosDe(mes, { forma, fecha }).map((p) => [p.desde, p.hasta, p.paga]);
  it('divide el mes por quincenas o lo deja entero', () => {
    expect(dias('2026-02', 'quincenal')).toEqual([[1, 15, 15], [16, 28, 28]]);
    expect(dias('2026-12', 'mensual')).toEqual([[1, 31, 31]]);
  });
  it('por semanas va de un día de pago al siguiente, sin importar si la fecha dada es de antes o después', () => {
    const viernes = [[1, 10, 4], [11, 17, 11], [18, 24, 18], [25, 31, 25]];
    for (const f of ['2026-12-18', '2025-01-03', '2027-03-05']) expect(dias('2026-12', 'semanal', f)).toEqual(viernes);
    expect(dias('2027-01', 'semanal', '2026-12-18')).toHaveLength(5);
    expect(dias('2026-12', 'bisemanal', '2026-12-18')).toEqual([[1, 17, 4], [18, 31, 18]]);
    expect(dias('2027-01', 'bisemanal', '2026-12-18')).toEqual([[1, 14, 1], [15, 28, 15], [29, 31, 29]]);
  });
  it('cada parte cubre todos los días del mes, una sola vez', () => {
    for (let m = 1; m <= 12; m += 1) for (const forma of ['semanal', 'bisemanal'] as const) for (const f of ['2026-01-05', '2026-06-30', '2027-12-31']) {
      const mes = `2026-${String(m).padStart(2, '0')}`;
      const l = dias(mes, forma, f).flatMap(([a, b]) => Array.from({ length: b! - a! + 1 }, (_, i) => a! + i));
      expect(l).toEqual(Array.from({ length: new Date(Date.UTC(2026, m, 0)).getUTCDate() }, (_, i) => i + 1));
    }
  });
  it('el salario se reparte sin perder un céntimo', () => {
    const s = { neto: 100001, primera: 40000, segunda: 60001, fecha_pago: '2027-01-28' };
    const de = (forma: 'semanal' | 'quincenal' | 'mensual') => pagosDeSalario(s, '2027-01', { forma, fecha: '2027-01-01' });
    expect(de('semanal')).toHaveLength(5);
    expect(de('semanal').reduce((x, p) => x + p.monto, 0)).toBe(100001);
    expect(de('quincenal').map((p) => [p.dia, p.monto])).toEqual([[15, 40000], [28, 60001]]);
    expect(de('mensual')).toEqual([{ nombre: '', dia: 28, monto: 100001 }]);
  });
  it('un gasto variable se reparte entre las semanas que faltan y todo suma el cierre', () => {
    const periodos = periodosDe('2026-12', { forma: 'semanal', fecha: '2026-12-04' });
    const sobre: Partida = { id: 1, tipo: 'gasto', sobre: true, nombre: 'Súper', categoria_id: 1, ref_id: null, planeado: 40000, quincena: 1, dia: 1, real: 13000, periodo: 1, real_en: [13000, 0, 0, 0], registros: 1, hecho: false };
    const r = resumirMes('2026-12', '2026-12-12', [sobre], [{ fecha: '2026-12-03', monto: 13000, signo: -1, tipo: 'gasto', extra: false }], false, 90000, periodos);
    expect(r.pendientes.map((p) => [p.periodo, p.monto])).toEqual([[2, 7000], [3, 10000], [4, 10000]]);
    expect(r.periodos.map((p) => p.plan.gastos)).toEqual([10000, 10000, 10000, 10000]);
    expect(r.periodos.at(-1)!.acumulado).toBe(r.al_cierre);
    expect(r.al_cierre).toBe(50000);
  });
});

describe('gastos cada varios meses', () => {
  it('toca cada tantos meses desde el indicado, también al cambiar de año', () => {
    const anual = { cada_meses: 12, desde: '2026-12' };
    expect(['2025-12', '2026-11', '2026-12', '2027-06', '2027-12'].map((m) => tocaEn(anual, m))).toEqual([false, false, true, false, true]);
    expect(['2026-11', '2027-01', '2027-02', '2027-03'].map((m) => tocaEn({ cada_meses: 2, desde: '2026-11' }, m))).toEqual([true, true, false, true]);
    expect(tocaEn({ cada_meses: 1, desde: '' }, '2026-05')).toBe(true);
  });
  it('dice cuál es el próximo', () => {
    expect(['2026-10', '2026-11', '2026-12', '2027-03'].map((m) => proximoMes({ cada_meses: 3, desde: '2026-11' }, m))).toEqual(['2026-11', '2026-11', '2027-02', '2027-05']);
  });
});
