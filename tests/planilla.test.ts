import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AJUSTES_INICIALES, calcularIncentivos, calcularSalario, redondearPlanilla, type AjustesPlanilla, type Rubro } from '../shared/planilla.ts';

// Resultados obtenidos con calculate_salary() del Control Mensual en Python, con montos ficticios.
const casos = JSON.parse(readFileSync(new URL('./planilla-original.json', import.meta.url), 'utf8')) as
  { modo: string; adelanto: number; datos: Record<string, string>; esperado: Record<string, number> }[];
const r = (id: number, nombre: string, clase: Rubro['clase'], calculo: Rubro['calculo'], valor: number, de_ley: boolean, orden: number, es_base = false): Rubro =>
  ({ id, nombre, clase, calculo, valor, de_ley, orden, es_base, activo: true });
const RUBROS = [
  r(1, 'Base', 'ingreso', 'fijo', 800000, false, 1, true), r(2, 'Anualidad', 'ingreso', 'porcentaje', 12.5, false, 2), r(3, 'Plus', 'ingreso', 'fijo', 45000, false, 3),
  r(4, 'CCSS', 'deduccion', 'porcentaje', 5.5, true, 10), r(5, 'JUPEMA', 'deduccion', 'porcentaje', 8, true, 11), r(6, 'Banco Popular', 'deduccion', 'porcentaje', 1, true, 12),
  r(7, 'Poliza', 'deduccion', 'fijo', 15321.35, true, 13), r(8, 'Asociacion', 'deduccion', 'porcentaje', 3.3, false, 14),
];
const MODOS: Record<string, AjustesPlanilla['base_renta']> = { gross: 'bruto', legal_deductions: 'deducciones_ley', ccss_rate: 'tasa_ccss' };

// Aquel truncaba a 5 céntimos: hasta 5 céntimos menos en cada uno de los 6 montos calculados.
const REDONDEO = 0.3;
describe('salario: igual que el Control Mensual original, salvo el redondeo', () => {
  it.each(casos.map((c, i) => [i + 1, c] as const))('caso %i', (_, { modo, adelanto, datos, esperado }) => {
    const n = (k: string, def: number) => (datos[k] === undefined ? def : Number(datos[k]));
    const res = calcularSalario({
      base: n('base_salary', 0), otros_ingresos: n('other_income', 0), otras_deducciones: n('manual_deductions', 0),
      primera: datos.advance_amount ? Number(datos.advance_amount) : null,
      rubros: Object.fromEntries(RUBROS.map((x) => [x.id, { activo: datos[`item_${x.id}_enabled`] !== '0', valor: x.valor, retroactivo: n(`item_${x.id}_retroactive_amount`, 0) }])),
    }, RUBROS, { ...AJUSTES_INICIALES, base_renta: MODOS[modo]!, adelanto });
    const pares: [number, string][] = [[res.bruto, 'gross_salary'], [res.de_ley, 'legal_total'], [res.voluntarias, 'voluntary_total'], [res.renta, 'income_tax_amount'],
      [res.base_gravable, 'income_tax_base_amount'], [res.primera, 'first_quincena_amount'], [res.segunda, 'second_quincena_amount'], [res.neto, 'total_net_salary']];
    for (const [valor, clave] of pares) expect(Math.abs(valor - esperado[clave]!), clave).toBeLessThanOrEqual(REDONDEO);
  });
  it('redondea a los 5 céntimos más cercanos', () => {
    expect([100.02, 100.03, 100.024, 100.05, 100.075, -7.03, 0].map(redondearPlanilla)).toEqual([100, 100.05, 100, 100.05, 100.1, -7.05, 0]);
    // 812 345,65 × 5,5 % = 44 679,01 y × 2,5 % = 20 308,64: uno baja y el otro sube.
    const res = calcularSalario({ base: 812345.65, otros_ingresos: 0, otras_deducciones: 0, primera: null, rubros: {} }, [RUBROS[0]!, { ...RUBROS[3]!, id: 20 }, { ...RUBROS[3]!, id: 21, valor: 2.5 }], AJUSTES_INICIALES);
    expect(res.componentes.slice(1).map((c) => c.monto)).toEqual([44679, 20308.65]);
  });
});

describe('incentivos', () => {
  const salarios = [{ anio: 2025, mes: 12, bruto: 600000 }, ...Array.from({ length: 11 }, (_, i) => ({ anio: 2026, mes: i + 1, bruto: 1200000 }))];
  it('aguinaldo: diciembre anterior a noviembre, entre doce', () => {
    expect(calcularIncentivos(2026, salarios, [], AJUSTES_INICIALES.incentivos)[0]).toMatchObject({ bruto: 1150000, meses_con_salario: 12 });
  });
  it('rechaza referencias circulares', () => {
    const [a, b] = AJUSTES_INICIALES.incentivos;
    expect(() => calcularIncentivos(2026, salarios, [], [{ ...a!, incluye: [b!.id] }, b!])).toThrow(/circular/);
  });
});
