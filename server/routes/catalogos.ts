import { z } from 'zod';
import * as f from '../campos.ts';
import { normalizar } from '../comercios.ts';
import { Hono } from 'hono';
import { hoy } from '../../shared/fechas.ts';
import { actualizar, crud, obtener } from '../crud.ts';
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

/** Saldo de la cuenta: NULL si la persona no lo ha declarado. En una tarjeta de crédito, negativo es lo que debe. */
const SALDO = `saldo_ref
  + COALESCE((SELECT SUM(CASE WHEN m.tipo = 'ingreso' THEN m.monto_crc ELSE -m.monto_crc END) FROM movimientos m
      WHERE m.cuenta_id = cuentas.id AND m.id > saldo_mov AND m.fecha >= saldo_fecha), 0)
  + COALESCE((SELECT SUM(m.monto_crc) FROM movimientos m
      WHERE m.cuenta_destino_id = cuentas.id AND m.id > saldo_mov AND m.fecha >= saldo_fecha), 0) saldo`;

/** Tarjetas y cuentas. El efectivo existe siempre: no se crea, no se edita y no lleva saldo. */
export const cuentas = new Hono<Entorno>();
cuentas.on(['PUT', 'DELETE'], ['/:id', '/:id/saldo'], async (c, next) => {
  const { tipo } = await obtener<{ tipo: string }>(db, 'cuentas', c.get('usuario').id, idDe(c));
  if (tipo === 'efectivo') throw new ErrorApi(409, 'El efectivo es una forma de pago fija. No se edita ni se borra.');
  await next();
});
cuentas.route('/', crud('cuentas', z.object({
  nombre: f.texto(60), tipo: z.enum(['credito', 'debito', 'cuenta', 'sinpe']), institucion: f.opcional(60),
  ultimos4: z.string().regex(/^(\d{4})?$/, 'deben ser 4 dígitos').default(''), alias_wallet: f.opcional(80),
  color: f.color, limite: f.monto.default(0), dia_corte: f.dia0, dia_pago: f.dia0, activo: f.si,
}), {
  orden: 'activo DESC, tipo, nombre COLLATE NOCASE', calculada: SALDO, enUso: [['movimientos', 'cuenta_id'], ['movimientos', 'cuenta_destino_id']],
  mensajeEnUso: 'Tiene movimientos registrados. Desactívela para ocultarla sin perder el historial.',
  preparar: (d) => ({ ...d, alias_norm: normalizar(String(d.alias_wallet || d.nombre)) }),
}));

/** Declarar el saldo de hoy (o dejar de llevarlo). Lo ya registrado se da por incluido. */
cuentas.put('/:id/saldo', async (c) => {
  const uid = c.get('usuario').id;
  const { saldo } = await leerCuerpo(c, z.object({ saldo: z.number().int().min(-1e13).max(1e13).nullable() }));
  const ultimo = await db.uno<{ id: number | null }>('SELECT MAX(id) id FROM movimientos WHERE user_id = ?', [uid]);
  await actualizar(db, 'cuentas', uid, idDe(c), { saldo_ref: saldo, saldo_fecha: hoy(), saldo_mov: ultimo?.id ?? 0 });
  return c.json({ ok: true });
});

export const ingresos = crud('ingresos', z.object({
  nombre: f.texto(), fuente: f.opcional(80), monto: f.montoPositivo, quincena: f.quincena, dia: f.dia,
  desde: f.mes, hasta: f.mes.nullable().default(null), activo: f.si, nota: f.opcional(),
}).refine((d) => !d.hasta || d.hasta >= d.desde, { path: ['hasta'], message: 'no puede ser anterior al inicio' }),
{ orden: 'activo DESC, quincena, dia, id' });

export const gastosFijos = crud('gastos_fijos', z.object({
  nombre: f.texto(), categoria_id: f.ref, sobre: f.si, monto: f.montoPositivo, quincena: f.quincena, dia: f.dia,
  monto2: f.monto.default(0), dia2: f.dia0, activo: f.si, nota: f.opcional(),
}).refine((d) => !d.sobre || d.categoria_id, { path: ['categoria_id'], message: 'un gasto variable necesita una categoría' }),
{ orden: 'activo DESC, quincena, dia, id', refs: { categoria_id: 'categorias' } });
