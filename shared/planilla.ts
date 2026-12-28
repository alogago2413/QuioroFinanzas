// Cálculo de salario. Sigue las reglas del Control Mensual original (ver tests/planilla.test.ts), salvo el redondeo:
// aquel bajaba siempre a los 5 céntimos anteriores y las colillas de la UCR van a los más cercanos.
// Aquí se trabaja en colones con decimales, como en una planilla; se pasa a céntimos al guardar.
export type TipoCalculo = 'porcentaje' | 'fijo';
export interface Rubro {
  id: number; nombre: string; clase: 'ingreso' | 'deduccion'; calculo: TipoCalculo;
  valor: number; de_ley: boolean; es_base: boolean; activo: boolean; orden: number;
}
export interface Tramo { desde: number; hasta: number | null; tasa: number }
export interface Incentivo {
  id: string; nombre: string; activo: boolean; modo: 'promedio' | 'suma';
  meses: { mes: number; anio: number }[]; // anio: 0 = año consultado, -1 = anterior
  incluye: string[]; rubros_deduccion: number[]; mes_pago: number;
}
export interface AjustesPlanilla {
  adelanto: number; aplicar_renta: boolean; base_renta: 'bruto' | 'deducciones_ley' | 'tasa_ccss';
  tasa_ccss: number; tramos: Tramo[]; incentivos: Incentivo[];
}
/** Una deuda que se rebaja en este salario. `valor` va en colones, como el resto de la planilla. */
export interface DeudaPlanilla { id: number; nombre: string; activo: boolean; valor: number }
export interface EntradaSalario {
  base: number; otros_ingresos: number; otras_deducciones: number;
  /** Primera quincena escrita a mano; null = porcentaje de adelanto. */
  primera: number | null;
  rubros: Record<string, { activo: boolean; valor: number; retroactivo: number }>;
  /** Los salarios guardados antes de que existieran no la traen. */
  deudas?: DeudaPlanilla[];
}
export interface Componente { nombre: string; clase: 'ingreso' | 'deduccion'; monto: number; de_ley: boolean; tasa: number; deuda_id?: number }
export interface ResultadoSalario {
  bruto: number; de_ley: number; voluntarias: number; renta: number; base_gravable: number;
  neto: number; primera: number; segunda: number; componentes: Componente[];
}

export const AJUSTES_INICIALES: AjustesPlanilla = {
  adelanto: 40, aplicar_renta: true, base_renta: 'bruto', tasa_ccss: 10.67,
  tramos: [
    { desde: 0, hasta: 918000, tasa: 0 },
    { desde: 918000, hasta: 1347000, tasa: 10 },
    { desde: 1347000, hasta: 2364000, tasa: 15 },
    { desde: 2364000, hasta: 4727000, tasa: 20 },
    { desde: 4727000, hasta: null, tasa: 25 },
  ],
  incentivos: [
    {
      id: 'aguinaldo', nombre: 'Aguinaldo', activo: true, modo: 'promedio',
      meses: [{ mes: 12, anio: -1 }, ...Array.from({ length: 11 }, (_, i) => ({ mes: i + 1, anio: 0 }))],
      incluye: [], rubros_deduccion: [], mes_pago: 12,
    },
    {
      id: 'salario_escolar', nombre: 'Salario escolar', activo: false, modo: 'promedio',
      meses: Array.from({ length: 12 }, (_, i) => ({ mes: i + 1, anio: 0 })),
      incluye: ['aguinaldo'], rubros_deduccion: [], mes_pago: 1,
    },
  ],
};

export function impuestoRenta(base: number, tramos: Tramo[]): number {
  return tramos.reduce((total, t) => base <= t.desde ? total
    : total + Math.max(Math.min(base, t.hasta ?? Infinity) - t.desde, 0) * t.tasa / 100, 0);
}

/** Redondea a los 5 céntimos más cercanos, como la planilla de la UCR. */
export function redondearPlanilla(valor: number): number {
  return Math.sign(valor) * Math.round(Math.abs(valor) * 20 + 1e-9) * 5 / 100;
}

const EXCLUIDAS_RENTA = ['renta', 'jupema', 'junta', 'capitalizacion', 'capitalización', 'pension', 'pensión', 'junafo', 'ahorro universitario'];

export function calcularSalario(entrada: EntradaSalario, rubros: Rubro[], ajustes: AjustesPlanilla): ResultadoSalario {
  const orden = [...rubros].sort((a, b) => a.orden - b.orden || a.id - b.id);
  const base = orden.find((r) => r.es_base);
  const componentes: Componente[] = [
    { nombre: base?.nombre ?? 'Salario base', clase: 'ingreso', monto: entrada.base, de_ley: false, tasa: 0 },
  ];
  let bruto = entrada.base + entrada.otros_ingresos;
  if (entrada.otros_ingresos) {
    componentes.push({ nombre: 'Otros ingresos', clase: 'ingreso', monto: entrada.otros_ingresos, de_ley: false, tasa: 0 });
  }
  const retroBase = base ? entrada.rubros[base.id]?.retroactivo ?? 0 : 0;
  if (base && retroBase) {
    bruto += retroBase;
    componentes.push({ nombre: `Retroactivo - ${base.nombre}`, clase: 'ingreso', monto: retroBase, de_ley: false, tasa: 0 });
  }

  let deLey = 0;
  let voluntarias = entrada.otras_deducciones;
  // Primero los ingresos (cada uno sobre el bruto acumulado) y después las deducciones sobre el bruto final.
  for (const clase of ['ingreso', 'deduccion'] as const) {
    for (const rubro of orden) {
      const datos = entrada.rubros[rubro.id];
      if (rubro.clase !== clase || rubro.es_base || !(datos?.activo ?? rubro.activo)) continue;
      const valor = datos?.valor ?? rubro.valor;
      const esPorcentaje = rubro.calculo === 'porcentaje';
      const monto = (esPorcentaje ? redondearPlanilla(bruto * valor / 100) : valor);
      const partes: [string, number, number][] = [[rubro.nombre, monto, esPorcentaje ? valor : 0]];
      if (datos?.retroactivo) partes.push([`Retroactivo - ${rubro.nombre}`, datos.retroactivo, 0]);
      for (const [nombre, importe, tasa] of partes) {
        if (clase === 'ingreso') bruto += importe;
        else if (rubro.de_ley) deLey += importe;
        else voluntarias += importe;
        componentes.push({ nombre, clase, monto: importe, de_ley: rubro.de_ley, tasa });
      }
    }
  }

  const deducible = ajustes.base_renta === 'bruto' ? 0
    : ajustes.base_renta === 'tasa_ccss' ? Math.max(bruto, 0) * ajustes.tasa_ccss / 100
    : componentes.filter((c) => c.clase === 'deduccion' && c.de_ley && !EXCLUIDAS_RENTA.some((e) => c.nombre.toLowerCase().includes(e)))
      .reduce((s, c) => s + c.monto, 0);
  const baseGravable = Math.max(bruto - deducible, 0);
  const renta = ajustes.aplicar_renta ? redondearPlanilla(impuestoRenta(baseGravable, ajustes.tramos)) : 0;
  if (renta > 0) {
    deLey += renta;
    componentes.push({ nombre: 'Impuesto sobre la renta', clase: 'deduccion', monto: renta, de_ley: true, tasa: 0 });
  }
  for (const d of entrada.deudas ?? []) {
    if (!d.activo || d.valor <= 0) continue;
    voluntarias += d.valor;
    componentes.push({ nombre: d.nombre, clase: 'deduccion', monto: d.valor, de_ley: false, tasa: 0, deuda_id: d.id });
  }
  if (entrada.otras_deducciones) {
    componentes.push({ nombre: 'Otras deducciones', clase: 'deduccion', monto: entrada.otras_deducciones, de_ley: false, tasa: 0 });
  }
  const neto = bruto - deLey - voluntarias;
  const primera = entrada.primera ?? Math.max(neto, 0) * ajustes.adelanto / 100;
  return { bruto, de_ley: deLey, voluntarias, renta, base_gravable: baseGravable, neto, primera, segunda: neto - primera, componentes };
}

export interface ResultadoIncentivo {
  id: string; nombre: string; activo: boolean; mes_pago: number; bruto: number; deducciones: number; neto: number;
  meses_con_salario: number; meses_total: number; detalle: { anio: number; mes: number; bruto: number }[];
}

/** Aguinaldo, salario escolar y otros incentivos a partir de los salarios brutos registrados. */
export function calcularIncentivos(
  anio: number, salarios: { anio: number; mes: number; bruto: number }[], rubros: Rubro[], incentivos: Incentivo[],
): ResultadoIncentivo[] {
  const porId = new Map(incentivos.map((i) => [i.id, i]));
  const listos = new Map<string, ResultadoIncentivo>();
  const calcular = (id: string, camino: string[]): ResultadoIncentivo | null => {
    if (camino.includes(id)) throw new Error('Los incentivos no pueden incluirse entre sí de forma circular');
    const previo = listos.get(id);
    if (previo) return previo;
    const inc = porId.get(id);
    if (!inc) return null;
    const detalle = inc.meses.map((m) => {
      const a = anio + m.anio;
      return { anio: a, mes: m.mes, bruto: salarios.filter((s) => s.anio === a && s.mes === m.mes).reduce((t, s) => t + s.bruto, 0) };
    });
    const incluido = inc.incluye.reduce((t, otro) => t + (calcular(otro, [...camino, id])?.bruto ?? 0), 0);
    const suma = detalle.reduce((t, d) => t + d.bruto, 0) + incluido;
    const bruto = inc.activo ? suma / (inc.modo === 'promedio' ? Math.max(inc.meses.length, 1) : 1) : 0;
    const deducciones = !inc.activo ? 0 : inc.rubros_deduccion.reduce((t, rid) => {
      const r = rubros.find((x) => x.id === rid && x.clase === 'deduccion' && x.activo);
      return !r ? t : t + (r.calculo === 'porcentaje' ? bruto * r.valor / 100 : r.valor);
    }, 0);
    const resultado: ResultadoIncentivo = {
      id, nombre: inc.nombre, activo: inc.activo, mes_pago: inc.mes_pago, bruto, deducciones, neto: bruto - deducciones,
      meses_con_salario: detalle.filter((d) => d.bruto > 0).length, meses_total: detalle.length, detalle,
    };
    listos.set(id, resultado);
    return resultado;
  };
  return incentivos.flatMap((i) => calcular(i.id, []) ?? []);
}
