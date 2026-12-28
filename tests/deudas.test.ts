import { describe, expect, it } from 'vitest';
import { interesDeCuota, proyectar } from '../shared/deudas.ts';

describe('deudas: interés y proyección', () => {
  it('interés igual todos los meses o por los días del mes', () => {
    expect(interesDeCuota({ saldo: 1_000_000_00, tasa: 12, por_dias: 0 }, '2026-02-10')).toBe(10_000_00);
    expect(interesDeCuota({ saldo: 1_000_000_00, tasa: 12, por_dias: 1 }, '2026-02-10')).toBe(9_205_47);
  });
  it('sin interés cuenta las cuotas; la póliza no baja la deuda', () => {
    expect(proyectar({ saldo: 100_00, tasa: 0, cuota: 25_00, cargo: 0 })).toEqual({ meses: 4, costo: 0 });
    expect(proyectar({ saldo: 100_00, tasa: 0, cuota: 25_00, cargo: 5_00 })).toEqual({ meses: 5, costo: 25_00 });
  });
  it('coincide con la fórmula de la cuota nivelada', () => {
    const [saldo, tasa, cuota] = [5_000_000_00, 14, 90_000_00];
    const i = tasa / 1200;
    expect(proyectar({ saldo, tasa, cuota, cargo: 0 })?.meses).toBe(Math.ceil(-Math.log(1 - saldo * i / cuota) / Math.log(1 + i)));
  });
  it('abonar extra adelanta y abarata; si no cubre el interés no hay fecha', () => {
    const d = { saldo: 5_000_000_00, tasa: 14, cuota: 90_000_00, cargo: 0 };
    const [igual, mes, una] = [proyectar(d)!, proyectar(d, 30_000_00)!, proyectar(d, 0, 1_000_000_00)!];
    expect(mes.meses).toBeLessThan(igual.meses);
    expect(una.costo).toBeLessThan(igual.costo);
    expect(proyectar({ ...d, cuota: 50_000_00 })).toBeNull();
    expect(proyectar({ ...d, cuota: 50_000_00 }, 30_000_00)).not.toBeNull();
    expect(proyectar(d, 0, d.saldo)).toEqual({ meses: 0, costo: 0 });
  });
});
