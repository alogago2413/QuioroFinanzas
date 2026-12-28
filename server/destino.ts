import { mesDe, nombreMes } from '../shared/fechas.ts';
import * as f from './campos.ts';
import { obtener } from './crud.ts';
import type { Consultas } from './db.ts';
import { ErrorApi } from './errores.ts';

/** Dónde cuenta un gasto o ingreso: en una línea del presupuesto, como extra de un mes, o en ninguno. */
export const camposDestino = { partida_id: f.ref, categoria_id: f.ref, presupuesto: f.mes.nullable().default(null), en_presupuesto: f.si.default(1) };
interface Pedido { partida_id: number | null; categoria_id: number | null; presupuesto: string | null; en_presupuesto: number }
export interface Destino { partida_id: number | null; categoria_id: number | null; mes: string; en_presupuesto: number }

/** `previo`: donde estaba. Un mes cerrado no recibe nada nuevo, pero lo que ya tenía se puede seguir editando. */
export async function resolverDestino(q: Consultas, uid: number, tipo: string, fecha: string, d: Pedido, previo?: Destino): Promise<Destino> {
  if (!d.en_presupuesto || tipo === 'transferencia') return { partida_id: null, categoria_id: d.categoria_id, mes: mesDe(fecha), en_presupuesto: tipo === 'transferencia' ? d.en_presupuesto : 0 };
  let destino: Destino = { partida_id: null, categoria_id: d.categoria_id, mes: d.presupuesto ?? mesDe(fecha), en_presupuesto: 1 };
  if (d.partida_id) {
    const p = await obtener<{ id: number; mes: string; tipo: string; categoria_id: number | null }>(q, 'partidas', uid, d.partida_id);
    const suTipo = p.tipo === 'deuda' && previo?.partida_id === p.id ? 'gasto' : p.tipo;
    if (suTipo !== tipo) throw new ErrorApi(422, 'La línea elegida no corresponde a este tipo de movimiento.');
    destino = { partida_id: p.id, categoria_id: p.categoria_id ?? d.categoria_id, mes: p.mes, en_presupuesto: 1 };
  }
  const cambia = !previo || !previo.en_presupuesto || previo.mes !== destino.mes || previo.partida_id !== destino.partida_id;
  if (cambia && await q.uno('SELECT 1 x FROM meses WHERE user_id = ? AND mes = ? AND cerrado = 1', [uid, destino.mes])) {
    throw new ErrorApi(409, `El presupuesto de ${nombreMes(destino.mes)} está cerrado. Elija otro mes o no lo asigne a un presupuesto.`);
  }
  return destino;
}
