import { hoy, nombreMes, sumarMeses } from '../../shared/fechas.ts';
import { formatoDinero } from '../../shared/dinero.ts';
import type { Partida } from '../../shared/presupuesto.ts';
import { usar } from './api.ts';
import type { Categoria } from './tipos.ts';
import { opcionesCategoria, type Campo, type Opciones, type Valores } from './ui/base.tsx';

/** A dónde va un gasto o ingreso: una línea del presupuesto de un mes, un extra de ese mes, o ningún presupuesto. */
export interface Destino { mes: string; existe: boolean; cerrado: boolean; partidas: Partida[] }
export const usarDestinos = (incluir?: string | null) => usar<Destino[]>(`/meses/destinos${incluir ? `?incluir=${incluir}` : ''}`);

const mesSugerido = (d: Destino[], fecha: string): string => {
  const mes = fecha.slice(0, 7);
  const abiertos = d.filter((x) => !x.cerrado);
  if (abiertos.some((x) => x.mes === mes)) return mes;
  // Si ese mes ya se cerró, lo natural es cargarlo al siguiente.
  return (mes >= sumarMeses(hoy().slice(0, 7), -1) && abiertos.find((x) => x.mes > mes)?.mes) || 'no';
};
const lineasDe = (d: Destino[], v: Valores) => (d.find((x) => x.mes === v.presupuesto)?.partidas ?? []).filter((p) => p.tipo === (v.tipo ?? 'gasto'));
const porCategoria = (lineas: Partida[], categoria: number | null | undefined) => {
  if (!categoria) return null;
  const suyas = lineas.filter((p) => p.categoria_id === categoria);
  return (suyas.find((p) => p.sobre) ?? (suyas.length === 1 ? suyas[0] : undefined))?.id ?? null;
};

/** Lo nuevo empieza sin presupuesto y sin categoría: la persona decide si lo asigna. */
export const SIN_ASIGNAR: Valores = { presupuesto: 'no', linea: null, categoria_id: null };
export function destinoInicial(d: Destino[], x: { fecha: string; tipo?: string; mes?: string; partida_id?: number | null; categoria_id?: number | null; en_presupuesto?: number | boolean }): Valores {
  const guardado = x.mes !== undefined;
  const presupuesto = x.en_presupuesto === 0 || x.en_presupuesto === false ? 'no' : x.mes || mesSugerido(d, x.fecha);
  const lineas = lineasDe(d, { presupuesto, tipo: x.tipo });
  const linea = lineas.find((p) => p.id === x.partida_id)?.id ?? porCategoria(lineas, x.categoria_id) ?? (guardado ? 'extra' : null);
  return { presupuesto, linea, categoria_id: x.categoria_id ?? null };
}
export function camposDestino(d: Destino[], categorias: Categoria[] | undefined, si: (v: Valores) => boolean = () => true): Campo[] {
  const enMes = (v: Valores) => si(v) && v.presupuesto !== 'no';
  const esGasto = (v: Valores) => (v.tipo ?? 'gasto') === 'gasto';
  const conMonto = (v: Valores) => new Set(lineasDe(d, v).filter((p) => p.sobre).map((p) => p.categoria_id));
  return [
    { n: 'presupuesto', e: '¿En cuál presupuesto se toma en cuenta?', t: 'lista', si, op: [['no', 'En ninguno, solo llevar el control'],
      ...d.map((x): [string, string] => [x.mes, `${nombreMes(x.mes)}${x.cerrado ? ' (cerrado)' : x.existe ? '' : ' (sin presupuesto todavía)'}`])] },
    { n: 'linea', e: '¿A qué pertenece?', t: 'lista', si: enMes, op: (v): Opciones => [['', 'Escoja una línea'],
      ...[...lineasDe(d, v)].sort((a, b) => Number(b.sobre) - Number(a.sobre)).map((p): [number, string] => [p.id, `${p.nombre} (${p.tipo === 'ingreso' ? 'previsto' : p.real > p.planeado ? 'pasado por' : 'quedan'} ${formatoDinero(p.tipo === 'ingreso' ? p.planeado : Math.abs(p.planeado - p.real))})`]),
      ['extra', esGasto(v) ? 'Es un gasto extra' : 'Es un ingreso extra']] },
    { n: 'categoria_id', e: 'Categoría', t: 'lista', opcional: true, si: (v) => si(v) && esGasto(v) && (v.presupuesto === 'no' || v.linea === 'extra'),
      op: (v) => opcionesCategoria(categorias?.filter((c) => v.presupuesto === 'no' || c.id === v.categoria_id || !conMonto(v).has(c.id)), v.categoria_id as number) },
  ];
}
/** Al cambiar de mes se busca la misma línea en el otro presupuesto. `sugerida`: categoría que suele tener ese comercio. */
export const cambioDestino = (d: Destino[], sugerida?: number | null) => (v: Valores, n: string): Valores => {
  if (n === 'tipo') return { ...v, linea: null };
  if (n !== 'presupuesto' || v.linea === 'extra') return v;
  const nombre = d.flatMap((x) => x.partidas).find((p) => p.id === v.linea)?.nombre;
  const lineas = lineasDe(d, v);
  return { ...v, linea: (nombre ? lineas.find((p) => p.nombre === nombre)?.id : porCategoria(lineas, sugerida)) ?? null };
};
export const cuerpoDestino = (v: Valores) => (v.presupuesto === 'no'
  ? { en_presupuesto: false, presupuesto: null, partida_id: null, categoria_id: v.categoria_id ?? null }
  : { en_presupuesto: true, presupuesto: v.presupuesto, partida_id: typeof v.linea === 'number' ? v.linea : null, categoria_id: v.linea === 'extra' ? v.categoria_id ?? null : null });
