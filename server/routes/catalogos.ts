import type { InValue } from '@libsql/client';
import { z } from 'zod';
import type { Moneda } from '../../shared/dinero.ts';
import * as f from '../campos.ts';
import { normalizar } from '../comercios.ts';
import { Hono } from 'hono';
import { hoy } from '../../shared/fechas.ts';
import { actualizar, crud, obtener } from '../crud.ts';
import { esTarjeta, ligarPendientes, porCuenta, SALDO, type TipoCuenta } from '../cuentas.ts';
import { cambiarEnPresupuestos } from '../mes.ts';
import { tasasDe } from '../tasas.ts';
import { db, transaccion } from '../db.ts';
import { ErrorApi, idDe, leerCuerpo } from '../errores.ts';
import type { Entorno } from '../seguridad.ts';
import { sugerirCategorias } from '../semillas.ts';

export const categorias = crud('categorias', z.object({
  nombre: f.texto(60), icono: z.string().max(30).default('etiqueta'), color: f.color, activo: f.si,
}), {
  orden: 'activo DESC, nombre COLLATE NOCASE',
  enUso: [['movimientos', 'categoria_id'], ['gastos_fijos', 'categoria_id'], ['partidas', 'categoria_id'], ['fondo_movimientos', 'categoria_id'], ['reglas_comercio', 'categoria_id']],
  mensajeEnUso: 'La categoría tiene movimientos o gastos. Desactívela para dejar de usarla sin perder el historial.',
});

categorias.post('/sugeridas', async (c) => c.json({ cantidad: await transaccion((t) => sugerirCategorias(t, c.get('usuario').id)) }, 201));

const SALDO_DECLARADO = z.number().int().min(-1e13).max(1e13).nullable();
/** Punto de partida de un saldo: lo ya registrado se da por incluido. */
async function desdeHoy(uid: number) {
  return { saldo_fecha: hoy(), saldo_mov: (await db.uno<{ id: number | null }>('SELECT MAX(id) id FROM movimientos WHERE user_id = ?', [uid]))?.id ?? 0 };
}

/** Cuentas de banco y tarjetas. El efectivo existe siempre: no se crea, no se edita y no lleva saldo. */
export const cuentas = new Hono<Entorno>();
cuentas.on(['PUT', 'DELETE'], ['/:id', '/:id/saldo'], async (c, next) => {
  const { tipo } = await obtener<{ tipo: string }>(db, 'cuentas', c.get('usuario').id, idDe(c));
  if (tipo === 'efectivo') throw new ErrorApi(409, 'El efectivo es una forma de pago fija. No se edita ni se borra.');
  await next();
});
const nombreCorto = (max: number) => z.string().trim().max(max).refine(f.sinNumeroCompleto, f.MENSAJE_NUMERO);
interface FilaCuenta { id: number; tipo: TipoCuenta; moneda: Moneda; banco_id: number | null }
async function prepararCuenta(d: Record<string, InValue>, uid: number, id?: number): Promise<Record<string, InValue>> {
  const { saldo, ...datos } = d;
  const tarjeta = esTarjeta(String(d.tipo));
  let banco: FilaCuenta | null = null;
  if (d.banco_id != null && d.tipo !== 'cuenta') {
    banco = await db.uno<FilaCuenta>("SELECT * FROM cuentas WHERE id = ? AND user_id = ? AND tipo = 'cuenta'", [d.banco_id, uid]);
    if (!banco || banco.id === id) throw new ErrorApi(422, 'Escoja una cuenta de banco para ligarla.');
  }
  // Lo que se paga con débito o SINPE sale de la cuenta ligada: usa su moneda y su saldo.
  const usaBanco = Boolean(banco) && d.tipo !== 'credito';
  const moneda = usaBanco ? banco!.moneda : d.moneda as Moneda;
  if (moneda !== 'CRC' && !(await tasasDe(uid)).some((t) => t.moneda === moneda)) throw new ErrorApi(422, 'Agregue primero esa moneda en Monedas.');
  if (id) {
    const previa = await obtener<FilaCuenta>(db, 'cuentas', uid, id);
    if (previa.moneda !== moneda) {
      const [donde, args] = porCuenta(uid, id);
      if (await db.uno(`SELECT 1 x FROM movimientos WHERE user_id = ? AND ${donde} LIMIT 1`, [uid, ...args])) throw new ErrorApi(409, 'Ya tiene movimientos en otra moneda. Cree una aparte para esta moneda.');
      await db.correr("UPDATE cuentas SET moneda = ? WHERE banco_id = ? AND user_id = ? AND tipo <> 'credito'", [moneda, id, uid]);
    }
    if (d.tipo !== 'cuenta') await db.correr('UPDATE cuentas SET banco_id = NULL WHERE banco_id = ? AND user_id = ?', [id, uid]);
  }
  return {
    ...datos, moneda, banco_id: banco?.id ?? null, ultimos4: tarjeta || d.tipo === 'cuenta' ? d.ultimos4! : '', alias_wallet: tarjeta ? d.alias_wallet! : '',
    alias_norm: tarjeta ? normalizar(String(d.alias_wallet || d.nombre)) : '',
    ...(usaBanco ? { saldo_ref: null } : !id && saldo != null ? { saldo_ref: saldo, ...await desdeHoy(uid) } : {}),
  };
}
cuentas.route('/', crud('cuentas', z.object({
  nombre: nombreCorto(60).pipe(f.texto(60)), tipo: z.enum(['credito', 'debito', 'cuenta', 'sinpe']), institucion: nombreCorto(60).default(''),
  ultimos4: z.string().regex(/^(\d{4})?$/, 'deben ser solo los últimos 4 dígitos').default(''), alias_wallet: nombreCorto(80).default(''), banco_id: f.ref, moneda: f.moneda,
  color: f.color, limite: f.monto.default(0), dia_corte: f.dia0, dia_pago: f.dia0, activo: f.si, saldo: SALDO_DECLARADO.default(null),
}), {
  orden: 'activo DESC, tipo, nombre COLLATE NOCASE', calculada: SALDO, enUso: [['movimientos', 'cuenta_id'], ['movimientos', 'cuenta_destino_id'], ['cuentas', 'banco_id']],
  mensajeEnUso: 'Tiene movimientos o tarjetas ligadas. Desactívela para ocultarla sin perder el historial.',
  preparar: prepararCuenta, despues: (uid) => ligarPendientes(db, uid),
}));

/** Declarar el saldo de hoy (o dejar de llevarlo). Lo ya registrado se da por incluido. En una de crédito también van su límite y sus fechas. */
cuentas.put('/:id/saldo', async (c) => {
  const uid = c.get('usuario').id;
  const { saldo, credito } = await leerCuerpo(c, z.object({ saldo: SALDO_DECLARADO, credito: z.object({ limite: f.monto, dia_corte: f.dia0, dia_pago: f.dia0 }).optional() }));
  const x = await obtener<FilaCuenta>(db, 'cuentas', uid, idDe(c));
  if (saldo != null && x.banco_id && x.tipo !== 'credito') throw new ErrorApi(409, 'Usa el saldo de la cuenta a la que está ligada. Defínalo en esa cuenta.');
  if (credito && x.tipo !== 'credito') throw new ErrorApi(422, 'Solo una tarjeta de crédito tiene límite.');
  await actualizar(db, 'cuentas', uid, idDe(c), { saldo_ref: saldo, ...await desdeHoy(uid), ...credito });
  return c.json({ ok: true });
});

export const ingresos = crud('ingresos', z.object({
  nombre: f.texto(), fuente: f.opcional(80), monto: f.montoPositivo, quincena: f.quincena, dia: f.dia, cada_pago: f.si.default(0),
  desde: f.mes, hasta: f.mes.nullable().default(null), activo: f.si, nota: f.opcional(),
}).refine((d) => !d.hasta || d.hasta >= d.desde, { path: ['hasta'], message: 'no puede ser anterior al inicio' }),
{ orden: 'activo DESC, quincena, dia, id', enPresupuestos: (q, uid, antes, despues) => cambiarEnPresupuestos(q, uid, 'ingreso', antes as never, despues as never) });

export const gastosFijos = crud('gastos_fijos', z.object({
  nombre: f.texto(), categoria_id: f.ref, sobre: f.si, monto: f.montoPositivo, quincena: f.quincena, dia: f.dia,
  monto2: f.monto.default(0), dia2: f.dia0, cada_pago: f.si.default(0), cada_meses: f.cadaMeses, desde: f.mes.or(z.literal('')).default(''), activo: f.si, nota: f.opcional(),
}).refine((d) => d.cada_meses === 1 || d.desde, { path: ['desde'], message: 'indique un mes en que le toca pagarlo' })
  .refine((d) => !d.sobre || d.categoria_id, { path: ['categoria_id'], message: 'un gasto variable necesita una categoría' })
  .refine((d) => !d.monto2 || d.sobre || d.quincena === 1, { path: ['quincena'], message: 'si se paga en dos partes, la primera va en la I quincena' })
  .transform((d) => (d.cada_meses === 1 ? { ...d, desde: '' } : { ...d, cada_pago: 0 })),
{ orden: 'activo DESC, quincena, dia, id', refs: { categoria_id: 'categorias' }, enPresupuestos: (q, uid, antes, despues) => cambiarEnPresupuestos(q, uid, 'gasto', antes as never, despues as never) });
