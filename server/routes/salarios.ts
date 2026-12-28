import { Hono } from 'hono';
import { z } from 'zod';
import { aCentimos, aUnidades } from '../../shared/dinero.ts';
import { hoy, nombreMes } from '../../shared/fechas.ts';
import { pagosDeSalario } from '../../shared/periodos.ts';
import { AJUSTES_INICIALES, calcularIncentivos, calcularSalario, type AjustesPlanilla, type EntradaSalario, type Rubro } from '../../shared/planilla.ts';
import * as f from '../campos.ts';
import { actualizar, insertar, obtener } from '../crud.ts';
import { db, transaccion, type Consultas } from '../db.ts';
import { ErrorApi, idDe, leerCuerpo } from '../errores.ts';
import { pagoDe } from '../pago.ts';
import type { Entorno } from '../seguridad.ts';
import { pagarDesdeSalario } from './deudas.ts';
import { sugerirDeducciones } from '../semillas.ts';

export const salarios = new Hono<Entorno>();
interface FilaSalario { id: number; anio: number; mes: number; fecha_pago: string; bruto: number; neto: number; primera: number; segunda: number; componentes: string; entrada: string | null }

export async function leerAjustes(uid: number): Promise<AjustesPlanilla> {
  const fila = await db.uno<{ valor: string }>("SELECT valor FROM ajustes_usuario WHERE user_id = ? AND clave = 'planilla'", [uid]);
  return fila ? { ...AJUSTES_INICIALES, ...JSON.parse(fila.valor) as Partial<AjustesPlanilla> } : AJUSTES_INICIALES;
}
export async function leerRubros(uid: number): Promise<Rubro[]> {
  const filas = await db.todos<Omit<Rubro, 'de_ley' | 'es_base' | 'activo'> & { de_ley: number; es_base: number; activo: number }>(
    'SELECT * FROM rubros WHERE user_id = ? ORDER BY orden, id', [uid]);
  return filas.map((r) => ({ ...r, de_ley: Boolean(r.de_ley), es_base: Boolean(r.es_base), activo: Boolean(r.activo) }));
}

salarios.get('/', async (c) => {
  const uid = c.get('usuario').id;
  const anio = Number(c.req.query('anio')) || Number(hoy().slice(0, 4));
  const [filas, rubros, ajustes, enPlan, deudas] = await Promise.all([
    db.todos<FilaSalario>('SELECT * FROM salarios WHERE user_id = ? ORDER BY anio DESC, mes DESC, id DESC', [uid]), leerRubros(uid), leerAjustes(uid),
    db.todos<{ nota: string }>("SELECT DISTINCT p.mes nota FROM partidas p WHERE p.user_id = ? AND p.tipo = 'ingreso' AND p.nombre LIKE 'Salario % (planilla)'", [uid]),
    db.todos('SELECT id, nombre, acreedor, cuota, cargo, saldo, tasa FROM deudas WHERE user_id = ? AND en_planilla = 1 AND activo = 1 ORDER BY acreedor, id', [uid]),
  ]);
  const base = filas.map((s) => ({ anio: s.anio, mes: s.mes, bruto: aUnidades(s.bruto) }));
  return c.json({
    anio, rubros, ajustes, deudas, en_plan: enPlan.map((p) => p.nota),
    salarios: filas.map((s) => ({ ...s, componentes: JSON.parse(s.componentes) as unknown, entrada: s.entrada ? JSON.parse(s.entrada) as unknown : null })),
    incentivos: calcularIncentivos(anio, base, rubros, ajustes.incentivos),
  });
});

/** Deducciones obreras usuales de Costa Rica, solo si la persona las pide. */
salarios.post('/rubros/sugeridos', async (c) => c.json({ cantidad: await transaccion((t) => sugerirDeducciones(t, c.get('usuario').id)) }, 201));

const decimal = z.number().min(-1e12).max(1e12);
const esquema = z.object({
  anio: z.number().int().min(2000).max(2100), mes: z.number().int().min(1).max(12), fecha_pago: f.fecha, nota: f.opcional(),
  entrada: z.object({
    base: z.number().min(0).max(1e12), otros_ingresos: decimal, otras_deducciones: decimal, primera: decimal.nullable(),
    rubros: z.record(z.string().regex(/^\d+$/), z.object({ activo: z.boolean(), valor: decimal, retroactivo: decimal })),
    deudas: z.array(z.object({ id: z.number().int().positive(), activo: z.boolean(), valor: z.number().min(0).max(1e12) })).max(50).default([]),
  }),
});
const nombreDeduccion = (d: { nombre: string; acreedor: string }) => (d.acreedor ? `${d.nombre}, ${d.acreedor}` : d.nombre);
/** El servidor siempre recalcula: no confía en los totales que muestra el navegador. */
async function preparar(q: Consultas, uid: number, d: z.output<typeof esquema>, previa: EntradaSalario | null) {
  const suyas = await q.todos<{ id: number; nombre: string; acreedor: string; moneda: string }>('SELECT id, nombre, acreedor, moneda FROM deudas WHERE user_id = ?', [uid]);
  const deudas = new Map(d.entrada.deudas.map((x) => {
    const deuda = suyas.find((y) => y.id === x.id && y.moneda === 'CRC');
    // Una deuda que ya se borró conserva el nombre con el que salió en esta colilla.
    const nombre = deuda ? nombreDeduccion(deuda) : previa?.deudas?.find((y) => y.id === x.id)?.nombre;
    if (!nombre) throw new ErrorApi(422, 'Una de las deudas ya no existe.');
    return [x.id, { ...x, nombre, valor: aUnidades(aCentimos(x.valor)) }];
  }));
  const entrada: EntradaSalario = { ...d.entrada, deudas: [...deudas.values()] };
  const r = calcularSalario(entrada, await leerRubros(uid), await leerAjustes(uid));
  const neto = aCentimos(r.neto);
  const primera = aCentimos(r.primera);
  const fila = {
    anio: d.anio, mes: d.mes, fecha_pago: d.fecha_pago, nota: d.nota, bruto: aCentimos(r.bruto), de_ley: aCentimos(r.de_ley),
    voluntarias: aCentimos(r.voluntarias), renta: aCentimos(r.renta), neto, primera, segunda: neto - primera,
    componentes: JSON.stringify(r.componentes), entrada: JSON.stringify(entrada),
  };
  return { fila, deducciones: [...deudas.values()].filter((x) => x.activo && x.valor > 0 && suyas.some((y) => y.id === x.id)).map((x) => ({ deuda_id: x.id, monto: aCentimos(x.valor) })) };
}
/** Guarda el salario y, en la misma operación, anota los pagos de las deudas que se rebajaron. */
async function guardar(uid: number, d: z.output<typeof esquema>, id?: number): Promise<number> {
  return transaccion(async (t) => {
    const antes = id ? await obtener<FilaSalario>(t, 'salarios', uid, id) : null;
    const { fila, deducciones } = await preparar(t, uid, d, antes?.entrada ? JSON.parse(antes.entrada) as EntradaSalario : null);
    if (id) await actualizar(t, 'salarios', uid, id, fila);
    const salario = id ?? await insertar(t, 'salarios', uid, fila);
    await pagarDesdeSalario(t, uid, salario, d.fecha_pago, deducciones, `Planilla de ${nombreMes(`${d.anio}-${String(d.mes).padStart(2, '0')}`)}`);
    return salario;
  });
}
salarios.post('/', async (c) => {
  const uid = c.get('usuario').id;
  return c.json({ id: await guardar(uid, await leerCuerpo(c, esquema)) }, 201);
});
salarios.put('/:id{[0-9]+}', async (c) => {
  const uid = c.get('usuario').id;
  await guardar(uid, await leerCuerpo(c, esquema), idDe(c));
  return c.json({ ok: true });
});
salarios.delete('/:id{[0-9]+}', async (c) => {
  const uid = c.get('usuario').id;
  await transaccion(async (t) => {
    const s = await obtener<FilaSalario>(t, 'salarios', uid, idDe(c));
    await pagarDesdeSalario(t, uid, s.id, s.fecha_pago, [], '');
    await t.correr('DELETE FROM salarios WHERE id = ? AND user_id = ?', [s.id, uid]);
  });
  return c.json({ ok: true });
});

/** Lleva los pagos del salario al plan del mes. Si ya estaban, actualiza el monto. */
salarios.post('/:id/al-plan', async (c) => {
  const uid = c.get('usuario').id;
  const s = await obtener<FilaSalario>(db, 'salarios', uid, idDe(c));
  const mes = `${s.anio}-${String(s.mes).padStart(2, '0')}`;
  await transaccion(async (t) => {
    const m = await t.uno<{ cerrado: number }>('SELECT cerrado FROM meses WHERE user_id = ? AND mes = ?', [uid, mes]);
    if (!m) throw new ErrorApi(409, 'Primero cree el plan de ese mes.');
    if (m.cerrado) throw new ErrorApi(409, 'El presupuesto de ese mes está cerrado.');
    const pagos = pagosDeSalario(s, mes, await pagoDe(t, uid)).map((p) => ({ ...p, nombre: ['Salario', p.nombre, '(planilla)'].filter(Boolean).join(' ') }));
    // Si cambió cómo le pagan, las líneas de antes que no se han recibido se quitan para no contar el salario dos veces.
    await t.correr(`DELETE FROM partidas WHERE user_id = ? AND mes = ? AND tipo = 'ingreso' AND ref_id IS NULL AND hecho = 0 AND nombre LIKE 'Salario%(planilla)' AND nombre NOT IN (${pagos.map(() => '?').join(', ')})
      AND NOT EXISTS (SELECT 1 FROM movimientos m WHERE m.partida_id = partidas.id AND m.user_id = partidas.user_id)`, [uid, mes, ...pagos.map((p) => p.nombre)]);
    for (const { nombre, monto: planeado, dia } of pagos) {
      const previa = await t.uno<{ id: number }>("SELECT id FROM partidas WHERE user_id = ? AND mes = ? AND tipo = 'ingreso' AND nombre = ?", [uid, mes, nombre]);
      if (planeado <= 0) continue;
      if (previa) await actualizar(t, 'partidas', uid, previa.id, { planeado });
      else await insertar(t, 'partidas', uid, { mes, tipo: 'ingreso', nombre, planeado, quincena: dia <= 15 ? 1 : 2, dia });
    }
  });
  return c.json({ mes });
});

const esquemaRubro = z.object({
  nombre: f.texto(80), clase: z.enum(['ingreso', 'deduccion']), calculo: z.enum(['porcentaje', 'fijo']), valor: z.number().min(0).max(1e12),
  de_ley: f.si, orden: z.number().int().min(0).max(9999), activo: f.si,
}).refine((d) => d.calculo !== 'porcentaje' || d.valor <= 100, { path: ['valor'], message: 'el porcentaje no puede pasar de 100' });
salarios.post('/rubros', async (c) => c.json({ id: await insertar(db, 'rubros', c.get('usuario').id, await leerCuerpo(c, esquemaRubro)) }, 201));
salarios.put('/rubros/:id', async (c) => { await actualizar(db, 'rubros', c.get('usuario').id, idDe(c), await leerCuerpo(c, esquemaRubro)); return c.json({ ok: true }); });
salarios.delete('/rubros/:id', async (c) => {
  const uid = c.get('usuario').id;
  const r = await obtener<{ id: number; es_base: number }>(db, 'rubros', uid, idDe(c));
  if (r.es_base) throw new ErrorApi(409, 'El salario base no se puede borrar.');
  await db.correr('DELETE FROM rubros WHERE id = ? AND user_id = ?', [r.id, uid]);
  return c.json({ ok: true });
});

const esquemaAjustes = z.object({
  adelanto: z.number().min(0).max(100), aplicar_renta: z.boolean(), base_renta: z.enum(['bruto', 'deducciones_ley', 'tasa_ccss']), tasa_ccss: z.number().min(0).max(100),
  tramos: z.array(z.object({ desde: z.number().min(0), hasta: z.number().positive().nullable(), tasa: z.number().min(0).max(100) })).min(1).max(10),
  incentivos: z.array(z.object({
    id: z.string().regex(/^[\w-]{1,40}$/), nombre: f.texto(60), activo: z.boolean(), modo: z.enum(['promedio', 'suma']),
    meses: z.array(z.object({ mes: z.number().int().min(1).max(12), anio: z.number().int().min(-1).max(0) })).min(1).max(24),
    incluye: z.array(z.string()).max(10), rubros_deduccion: z.array(z.number().int()).max(50), mes_pago: z.number().int().min(1).max(12),
  })).max(10),
});
salarios.put('/ajustes', async (c) => {
  const uid = c.get('usuario').id;
  const d = await leerCuerpo(c, esquemaAjustes);
  try { calcularIncentivos(2026, [], [], d.incentivos); } catch (e) { throw new ErrorApi(422, (e as Error).message); }
  await db.correr("INSERT INTO ajustes_usuario (user_id, clave, valor) VALUES (?, 'planilla', ?) ON CONFLICT(user_id, clave) DO UPDATE SET valor = excluded.valor", [uid, JSON.stringify(d)]);
  return c.json({ ok: true });
});
