import { nombreMes } from '../../shared/fechas.ts';

export interface Lista { id: number; nombre: string; partida_id: number | null; categoria_id: number | null; mes: string; periodo: string; lugar: string; creada: string; cerrada: string; total: number; movimiento_id: number | null; propio: number; articulos: number; echados: number; estimado: number; canasto: number }
export interface Articulo { id: number; nombre: string; cantidad: number; precio: number; costo: number | null; en_canasto: number; lugar: string; seccion: string; unidad: string; nota: string }
/** «2 kg», «3 latas» o solo el número. */
export const cuantoDe = (n: number, unidad: string): string => `${n.toLocaleString('es-CR')}${unidad && ` ${n === 1 || ['kg', 'g', 'ml'].includes(unidad) ? unidad : `${unidad}s`}`}`;
/** Lo que costó de verdad o, mientras no se compre, el estimado. */
export const totalDe = (a: Articulo) => a.costo ?? Math.round(a.cantidad * a.precio);
export const lugarDe = (l: Lista) => (l.mes ? `${l.partida_id ? 'Presupuesto' : 'Gasto extra'} de ${nombreMes(l.mes, false)}` : 'Sin presupuesto');
