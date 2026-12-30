import type { Moneda } from '../shared/dinero.ts';
import { fechaEnMes, hoy, mesDe, sumarDias, sumarMeses } from '../shared/fechas.ts';
import type { TipoPartida } from '../shared/presupuesto.ts';
import { db } from './db.ts';
import { cargarMes, previstoDe } from './mes.ts';
import { tasasDe } from './tasas.ts';

const MESES = 3; // este y los dos que siguen
/** Algo por pagar o recibir. `monto` va en negativo si sale; nulo en una tarjeta, porque sus compras ya se restaron al hacerlas. */
export interface Proximo { clave: string; nombre: string; tipo: TipoPartida | 'tarjeta'; fecha: string; monto: number | null; saldo: number; atrasado: boolean; /** Sale de lo fijo: ese mes aún no tiene presupuesto. */ previsto: boolean; /** La línea del presupuesto, si se puede registrar desde aquí. */ partida_id: number | null; /** Gasto del día a día, sin fecha exacta. */ sobre: boolean; ruta: string }
export interface Proximos { existe: boolean; en_mano: number; meses: string[]; pagos: Proximo[] }

export async function proximosDe(uid: number, hoyIso = hoy()): Promise<Proximos> {
  const actual = mesDe(hoyIso);
  const meses = Array.from({ length: MESES }, (_, i) => sumarMeses(actual, i));
  const [datos, deudas, tarjetas, tasas] = await Promise.all([
    Promise.all(meses.map((m) => cargarMes(uid, m, hoyIso))),
    // Las que se pagan fuera del presupuesto también hay que pagarlas.
    db.todos<{ id: number; nombre: string; cuota: number; saldo: number; dia: number; moneda: Moneda; inicio: string; ultimo: string | null }>(`SELECT d.id, d.nombre, d.cuota, d.saldo, d.dia, d.moneda, d.inicio,
      (SELECT MAX(p.fecha) FROM deuda_pagos p WHERE p.deuda_id = d.id AND p.user_id = d.user_id AND p.extra = 0) ultimo
      FROM deudas d WHERE d.user_id = ? AND d.activo = 1 AND d.en_planilla = 0 AND d.cuota > 0 AND d.saldo > 0 AND (d.en_presupuesto = 0 OR d.moneda <> 'CRC')`, [uid]),
    db.todos<{ id: number; nombre: string; dia_pago: number; pagada: string | null }>(`SELECT c.id, c.nombre, c.dia_pago, (SELECT MAX(m.fecha) FROM movimientos m WHERE m.user_id = c.user_id AND m.tipo = 'transferencia' AND m.cuenta_destino_id = c.id) pagada
      FROM cuentas c WHERE c.user_id = ? AND c.tipo = 'credito' AND c.activo = 1 AND c.dia_pago > 0`, [uid]),
    tasasDe(uid),
  ]);
  const base = datos[0]!;
  const pagos: Omit<Proximo, 'saldo'>[] = [];
  for (const [i, mes] of meses.entries()) {
    const d = datos[i]!;
    const lista = d.existe ? d.resumen.pendientes : await previstoDe(uid, mes, hoyIso);
    for (const p of lista) pagos.push({ clave: `${mes}:${p.partida_id}:${p.fecha}`, nombre: p.nombre, tipo: p.tipo, fecha: p.fecha, monto: p.tipo === 'ingreso' ? p.monto : -p.monto, atrasado: p.atrasado, previsto: !d.existe, partida_id: d.existe ? p.partida_id : null,
      sobre: d.existe ? Boolean(d.partidas.find((x) => x.id === p.partida_id)?.sobre) : false, ruta: d.existe ? `/plan/${mes}/${p.partida_id}` : '' });
    for (const x of deudas) {
      const fecha = fechaEnMes(mes, x.dia);
      const tasa = x.moneda === 'CRC' ? 1 : tasas.find((t) => t.moneda === x.moneda)?.venta;
      if (!tasa || mesDe(x.inicio) > mes || (x.ultimo && mesDe(x.ultimo) >= mes)) continue;
      pagos.push({ clave: `deuda:${x.id}:${fecha}`, nombre: x.nombre, tipo: 'deuda', fecha, monto: -Math.round(Math.min(x.cuota, x.saldo) * tasa), atrasado: fecha < hoyIso, previsto: false, partida_id: null, sobre: false, ruta: `/deudas/${x.id}` });
    }
    for (const t of tarjetas) {
      const fecha = fechaEnMes(mes, t.dia_pago);
      const anterior = sumarDias(fechaEnMes(sumarMeses(mes, -1), t.dia_pago), 7);
      if (fecha < hoyIso || (t.pagada && t.pagada > anterior)) continue;
      pagos.push({ clave: `tarjeta:${t.id}:${fecha}`, nombre: t.nombre, tipo: 'tarjeta', fecha, monto: null, atrasado: false, previsto: false, partida_id: null, sobre: false, ruta: `/tarjetas/${t.id}` });
    }
  }
  // Lo atrasado se espera para hoy. El mismo día, primero lo que entra.
  const cuando = (p: { fecha: string }) => (p.fecha < hoyIso ? hoyIso : p.fecha);
  pagos.sort((a, b) => cuando(a).localeCompare(cuando(b)) || Number((b.monto ?? 0) > 0) - Number((a.monto ?? 0) > 0) || a.fecha.localeCompare(b.fecha));
  let saldo = base.resumen.en_mano;
  return { existe: base.existe, en_mano: saldo, meses, pagos: pagos.map((p) => ({ ...p, saldo: (saldo += p.monto ?? 0) })) };
}
