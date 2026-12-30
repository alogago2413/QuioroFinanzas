import type { Moneda } from '../shared/dinero.ts';
import { hoy, mesesEntre, sumarMeses } from '../shared/fechas.ts';
import { ENTRA, SALDO, SALE, SUYAS } from './cuentas.ts';
import { db } from './db.ts';
import { tasasDe } from './tasas.ts';

export interface PuntoPatrimonio { mes: string; cuentas: number; ahorros: number; guardado: number; tarjetas: number; deudas: number; total: number }
type Clave = 'cuentas' | 'ahorros' | 'guardado' | 'tarjetas' | 'deudas';
interface Parte { id: number; moneda: Moneda; saldo: number; inicio?: string }
interface Cambio { id: number; mes: string; monto: number }

/**
 * Lo que la persona tiene menos lo que debe, al cierre de cada mes (hasta doce). No se guarda: parte de los saldos de hoy
 * y les devuelve lo registrado después de cada mes. Las otras monedas se cambian al tipo de hoy.
 */
export async function patrimonio(uid: number): Promise<PuntoPatrimonio[]> {
  const mes = hoy().slice(0, 7);
  const primero = await db.uno<{ f: string | null }>(`SELECT MIN(f) f FROM (SELECT MIN(fecha) f FROM movimientos WHERE user_id = ?1 UNION ALL SELECT MIN(fecha) FROM ahorro_movimientos WHERE user_id = ?1
    UNION ALL SELECT MIN(fecha) FROM fondo_movimientos WHERE user_id = ?1 UNION ALL SELECT MIN(fecha) FROM deuda_pagos WHERE user_id = ?1)`, [uid]);
  const desde = [primero?.f?.slice(0, 7) ?? mes, sumarMeses(mes, -11)].sort()[1]!;
  const meses = mesesEntre(desde > mes ? mes : desde, mes);
  const tras = `${meses[0]}-32`; // lo del primer mes ya está en su cierre
  const [tasas, cuentas, porCuenta, ahorros, porAhorro, fondos, porFondo, deudas, porDeuda] = await Promise.all([
    tasasDe(uid),
    db.todos<Parte & { tipo: string }>(`SELECT id, tipo, moneda, ${SALDO} FROM cuentas WHERE user_id = ? AND activo = 1 AND saldo_ref IS NOT NULL`, [uid]),
    db.todos<Cambio>(`SELECT id, mes, SUM(monto) monto FROM (
      SELECT cuentas.id id, substr(m.fecha, 1, 7) mes, CASE WHEN m.tipo = 'ingreso' THEN ${SALE} ELSE -${SALE} END monto FROM cuentas JOIN movimientos m ON m.user_id = cuentas.user_id AND m.cuenta_id IN ${SUYAS} WHERE cuentas.user_id = ?1 AND cuentas.saldo_ref IS NOT NULL AND m.fecha > ?2
      UNION ALL SELECT cuentas.id, substr(m.fecha, 1, 7), ${ENTRA} FROM cuentas JOIN movimientos m ON m.user_id = cuentas.user_id AND m.cuenta_destino_id IN ${SUYAS} WHERE cuentas.user_id = ?1 AND cuentas.saldo_ref IS NOT NULL AND m.fecha > ?2) GROUP BY 1, 2`, [uid, tras]),
    db.todos<Parte>("SELECT a.id, 'CRC' moneda, a.inicial + COALESCE((SELECT SUM(m.monto) FROM ahorro_movimientos m WHERE m.ahorro_id = a.id), 0) saldo FROM ahorros a WHERE a.user_id = ? AND a.activo = 1", [uid]),
    db.todos<Cambio>('SELECT ahorro_id id, substr(fecha, 1, 7) mes, SUM(monto) monto FROM ahorro_movimientos WHERE user_id = ? AND fecha > ? GROUP BY 1, 2', [uid, tras]),
    db.todos<Parte>('SELECT x.id, x.moneda, COALESCE((SELECT SUM(m.monto) FROM fondo_movimientos m WHERE m.fondo_id = x.id), 0) saldo FROM fondos x WHERE x.user_id = ? AND x.activo = 1', [uid]),
    db.todos<Cambio>('SELECT fondo_id id, substr(fecha, 1, 7) mes, SUM(monto) monto FROM fondo_movimientos WHERE user_id = ? AND fecha > ? GROUP BY 1, 2', [uid, tras]),
    // Las que ya terminó de pagar también pesaban antes.
    db.todos<Parte>('SELECT id, moneda, -saldo saldo, inicio FROM deudas WHERE user_id = ? AND (activo = 1 OR saldo = 0)', [uid]),
    db.todos<Cambio>('SELECT deuda_id id, substr(fecha, 1, 7) mes, SUM(capital) monto FROM deuda_pagos WHERE user_id = ? AND fecha > ? GROUP BY 1, 2', [uid, tras]),
  ]);
  const grupos: [Clave, Parte[], Cambio[]][] = [
    ['cuentas', cuentas.filter((c) => c.tipo !== 'credito'), porCuenta], ['tarjetas', cuentas.filter((c) => c.tipo === 'credito'), porCuenta],
    ['ahorros', ahorros, porAhorro], ['guardado', fondos, porFondo], ['deudas', deudas, porDeuda],
  ];
  const cambio = (moneda: Moneda, saldo: number) => (moneda === 'CRC' ? 1 : tasas.find((t) => t.moneda === moneda)?.[saldo < 0 ? 'venta' : 'compra'] ?? 0);
  return meses.map((m) => {
    const p: PuntoPatrimonio = { mes: m, cuentas: 0, ahorros: 0, guardado: 0, tarjetas: 0, deudas: 0, total: 0 };
    for (const [clave, partes, cambios] of grupos) for (const x of partes) {
      if (x.inicio && x.inicio.slice(0, 7) > m) continue; // todavía no tenía esa deuda
      const saldo = m === mes ? x.saldo : x.saldo - cambios.filter((k) => k.id === x.id && k.mes > m).reduce((s, k) => s + k.monto, 0);
      p[clave] += Math.round(saldo * cambio(x.moneda, saldo));
    }
    p.total = p.cuentas + p.ahorros + p.guardado + p.tarjetas + p.deudas;
    return p;
  });
}
