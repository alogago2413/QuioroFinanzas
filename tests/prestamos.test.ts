import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { armarCuotas, avisoTope, describirAbono, describirForma, paraCubrir, dias360, estadoPrestamo, primeraSugerida, revisarCondiciones, type AbonoBase, type Condiciones, type EstadoCuota, type Forma } from '../shared/prestamos.ts';

const base: Condiciones = { monto: 100_000_00, tasa: 0, tasa_mora: 0, inicio: '2026-01-10', forma: 'libre', plan_desde: '2026-01-10', primera: '', cuotas: 0, cuota: 0, dia1: 15, dia2: 30, cada: 0 };
const con = (x: Partial<Condiciones>): Condiciones => {
  const c = { ...base, ...x, plan_desde: x.plan_desde ?? x.inicio ?? base.plan_desde };
  return { ...c, primera: x.primera ?? (c.forma === 'libre' ? '' : primeraSugerida(c)) };
};
const abonos = (...x: [string, number][]): AbonoBase[] => x.map(([fecha, monto], i) => ({ id: i + 1, fecha, monto }));

// Resultados obtenidos con receivable_statement() del Control Mensual en Python, con montos ficticios.
const casos = JSON.parse(readFileSync(new URL('./prestamos-original.json', import.meta.url), 'utf8')) as
  { forma: Forma; monto: number; tasa: number; tasa_mora: number; inicio: string; meses: number; vence: string; al: string; abonos: AbonoBase[]; esperado: Record<string, number>; cuotas: [string, number, number, number, string][] }[];
const ESTADOS: Record<string, EstadoCuota> = { pagada: 'pagada', vencida: 'atrasada', parcial: 'parcial', pendiente: 'pendiente' };
describe('préstamos: igual que el Control Mensual original', () => {
  it.each(casos.map((c, i) => [i + 1, c.forma, c] as const))('caso %i, %s', (_, forma, c) => {
    const p = con({ forma, monto: c.monto, tasa: c.tasa, tasa_mora: c.tasa_mora, inicio: c.inicio, cuotas: c.meses * (forma === 'quincenal' ? 2 : 1), dia1: forma === 'mensual' ? Number(c.inicio.slice(8)) : 15, ...(c.vence ? { primera: c.vence } : {}) });
    const e = estadoPrestamo(p, c.abonos, c.al);
    // Python redondea medio céntimo al par; se acepta esa diferencia acumulada.
    for (const [k, v] of Object.entries(c.esperado)) expect(Math.abs((e as unknown as Record<string, number>)[k]! - v), k).toBeLessThanOrEqual(k.startsWith('cuotas') || k.startsWith('dias') ? 0 : 4);
    expect(e.cuotas.map((x) => [x.fecha, x.estado])).toEqual(c.cuotas.map((x) => [x[0], ESTADOS[x[4]]]));
    e.cuotas.forEach((x, i) => { expect(Math.abs(x.pago - c.cuotas[i]![1])).toBeLessThanOrEqual(4); expect(Math.abs(x.interes - c.cuotas[i]![2])).toBeLessThanOrEqual(2); });
  });
});

describe('préstamos: a qué corresponde cada abono', () => {
  const plan = con({ forma: 'mensual', cuotas: 4, dia1: 10, primera: '2026-02-10' }); // cuatro cuotas de 25 000
  const ver = (lista: AbonoBase[], al = '2026-03-15') => { const e = estadoPrestamo(plan, lista, al); return { e, cuotas: e.cuotas.map((x) => [x.estado, x.pagado, x.falta]) }; };
  it('sin indicar, va a la cuota más vieja', () => {
    const { e, cuotas } = ver(abonos(['2026-02-10', 25_000_00], ['2026-03-10', 10_000_00]));
    expect(cuotas).toEqual([['pagada', 25_000_00, 0], ['atrasada', 10_000_00, 15_000_00], ['pendiente', 0, 25_000_00], ['pendiente', 0, 25_000_00]]);
    expect([describirAbono(e, 1), describirAbono(e, 2)]).toEqual(['Cuota 1 de 4', 'Cuota 2 de 4']);
    expect([e.vencido, paraCubrir(plan, e, 2), paraCubrir(plan, e, 1)]).toEqual([15_000_00, 15_000_00, 0]);
  });
  it('a la cuota indicada, y lo que sobra a la más vieja', () => {
    const { e, cuotas } = ver([{ id: 1, fecha: '2026-03-10', monto: 30_000_00, cuota: 2 }]);
    expect(cuotas.map((x) => x[1])).toEqual([5_000_00, 25_000_00, 0, 0]);
    expect([e.vencido, e.cuotas_vencidas, e.atrasado_desde, describirAbono(e, 1)]).toEqual([20_000_00, 1, '2026-02-10', 'Cuotas 1 y 2 de 4']);
  });
  it('el abono aparte baja la deuda sin pagar la cuota que toca', () => {
    const { e, cuotas } = ver([{ id: 1, fecha: '2026-02-05', monto: 30_000_00, cuota: 0 }], '2026-02-12');
    expect(cuotas.map((x) => x[0])).toEqual(['atrasada', 'pendiente', 'parcial', 'pagada']);
    expect([e.saldo, e.vencido, e.termina, describirAbono(e, 1)]).toEqual([70_000_00, 25_000_00, '2026-04-10', 'Abono aparte']);
  });
  it('lo pagado antes del plan no cuenta como cuota, y una cuota inexistente se reparte sola', () => {
    const p = { ...plan, plan_desde: '2026-01-20' };
    const e = estadoPrestamo(p, [{ id: 1, fecha: '2026-01-15', monto: 20_000_00, cuota: 1 }, { id: 2, fecha: '2026-02-10', monto: 20_000_00, cuota: 99 }], '2026-02-12');
    expect(e.reparto[1]!.destino).toBe('antes');
    expect(e.cuotas.map((x) => x.estado)).toEqual(['pagada', 'pendiente', 'pendiente', 'pendiente']);
  });
  it('con interés, pagar lo sugerido deja la cuota completa', () => {
    const p = con({ forma: 'mensual', cuotas: 4, tasa: 24, tasa_mora: 30, dia1: 10, primera: '2026-02-10' });
    for (const al of ['2026-02-10', '2026-02-25']) {
      const monto = paraCubrir(p, estadoPrestamo(p, [], al), 1);
      const e = estadoPrestamo(p, [{ id: 1, fecha: al, monto, cuota: 1 }], al);
      expect(e.cuotas.map((x) => x.estado)).toEqual(['pagada', 'pendiente', 'pendiente', 'pendiente']);
      expect(e.cuotas[0]!.pagado).toBe(monto);
    }
  });
});

describe('préstamos: reglas propias', () => {
  it('sin tasa no aparece ningún interés, aunque se atrase', () => {
    const p = con({ forma: 'mensual', cuota: 40_000_00, dia1: 30, primera: '2026-01-30' });
    const e = estadoPrestamo(p, abonos(['2026-02-15', 40_000_00]), '2026-06-01');
    expect(e.cuotas.map((x) => [x.fecha, x.pago, x.estado])).toEqual([['2026-01-30', 40_000_00, 'pagada'], ['2026-02-28', 40_000_00, 'atrasada'], ['2026-03-30', 20_000_00, 'atrasada']]);
    expect(e).toMatchObject({ interes: 0, mora: 0, interes_previsto: 0, total: 60_000_00, vencido: 60_000_00, al_dia: 60_000_00, atrasado_desde: '2026-02-28', proxima: null });
  });
  it.each<[string, Partial<Condiciones>]>([
    ['fin de mes con febrero', { forma: 'mensual', cuotas: 14, dia1: 31, inicio: '2026-01-31' }], ['quincenas', { forma: 'quincenal', cuotas: 30, inicio: '2026-01-10' }], ['quincenas 5 y 20', { forma: 'quincenal', cuotas: 9, dia1: 5, dia2: 20 }],
    ['semanas', { forma: 'semanal', cuotas: 60 }], ['cada 10 días', { forma: 'dias', cada: 10, cuota: 9_000_00 }], ['primer pago lejano', { forma: 'mensual', cuotas: 6, dia1: 15, primera: '2026-04-15' }], ['un pago', { forma: 'unico', primera: '2026-09-03' }],
  ])('pagar cada cuota a tiempo lo deja en cero: %s', (_, x) => {
    const p = con({ tasa: 24, tasa_mora: 36, ...x });
    expect(revisarCondiciones(p)).toBeNull();
    const cuotas = armarCuotas(p)!;
    const pagos = cuotas.map((c, i) => ({ id: i + 1, fecha: c.fecha, monto: c.pago }));
    cuotas.forEach((c, i) => {
      const e = estadoPrestamo(p, pagos.slice(0, i), c.fecha);
      expect(e.proxima, `cuota ${c.numero}`).toEqual({ fecha: c.fecha, monto: c.pago });
      expect(e.vencido + e.mora).toBe(0);
    });
    const fin = estadoPrestamo(p, pagos, '2030-01-01');
    expect(fin).toMatchObject({ total: 0, sobra: 0, proxima: null, cuotas_vencidas: 0 });
    expect(cuotas.reduce((t, c) => t + c.capital, 0)).toBe(p.monto);
  });
  it('una forma de pago nueva reparte solo lo que falta', () => {
    const p = con({ monto: 450_000_00, forma: 'mensual', cuota: 40_000_00, dia1: 30, plan_desde: '2026-07-30', primera: '2026-07-30' });
    const e = estadoPrestamo(p, abonos(['2026-01-10', 30_000_00], ['2026-07-30', 40_000_00], ['2026-08-15', 40_000_00]), '2026-08-20');
    expect(e.cuotas).toHaveLength(10);
    expect(e.cuotas.at(-1)).toMatchObject({ fecha: '2027-04-30', pago: 20_000_00 });
    expect(e.proxima).toEqual({ fecha: '2026-08-30', monto: 40_000_00 });
    expect(e.saldo).toBe(340_000_00);
  });
  it('sin tasa de mora, lo atrasado sigue con el interés normal', () => {
    const e = estadoPrestamo(con({ forma: 'unico', primera: '2026-02-10', tasa: 12 }), [], '2026-04-10');
    expect(e).toMatchObject({ interes: 3_000_00, mora: 0, al_dia: 103_000_00 });
  });
  it('rechaza lo que no tiene sentido', () => {
    expect(revisarCondiciones(con({ forma: 'mensual', tasa: 60, cuota: 5_000_00 }))).toMatch(/no se termina de pagar/);
    expect(revisarCondiciones(con({ forma: 'mensual' }))).toMatch(/cuántas cuotas/);
    expect(revisarCondiciones(con({ forma: 'quincenal', cuotas: 3, dia1: 30, dia2: 15, primera: '2026-02-15' }))).toMatch(/menor/);
    expect(revisarCondiciones(con({}), abonos(['2026-02-01', 100_000_01]))).toMatch(/superan/);
    expect(revisarCondiciones(con({}), abonos(['2026-01-09', 1]))).toMatch(/anterior/);
  });
  it('fechas, textos y tope legal', () => {
    expect(primeraSugerida(con({ forma: 'quincenal', inicio: '2026-01-10' }))).toBe('2026-01-30');
    expect(dias360('2026-01-31', '2026-03-01')).toBe(31);
    expect(describirForma(con({ forma: 'semanal', primera: '2026-01-16' }))).toBe('Cada semana, los viernes');
    expect(avisoTope('CRC', 1_000_000_00, 36.48, '2026-12-01')).toBeNull();
    expect(avisoTope('CRC', 1_000_000_00, 40, '2027-01-02')).toMatch(/36,48.*Confirme/);
    expect(avisoTope('CRC', 500_000_00, 40, '2026-12-01')).toBeNull();
  });
});
