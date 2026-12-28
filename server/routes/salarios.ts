import { Hono } from 'hono';
import { z } from 'zod';
import { aCentimos, aUnidades } from '../../shared/dinero.ts';
import { hoy, nombreMes } from '../../shared/fechas.ts';
import { pagosDeSalario } from '../../shared/periodos.ts';
import { calcularIncentivos, calcularSalario, type EntradaSalario } from '../../shared/planilla.ts';
import * as f from '../campos.ts';
import { actualizar, insertar, obtener, verificarRefs } from '../crud.ts';
import { db, transaccion, type Consultas } from '../db.ts';
import { ErrorApi, idDe, leerCuerpo } from '../errores.ts';
import { pagoDe } from '../pago.ts';
import type { Entorno } from '../seguridad.ts';
import { pagarDesdeSalario } from './deudas.ts';
import { ajustesDe, leerEmpresas, rubrosDe, sugerirDeducciones, type Empresa } from '../empresas.ts';

export const salarios = new Hono<Entorno>();
const idEmpresa = z.number().int().positive();
interface FilaSalario { id: number; anio: number; mes: number; fecha_pago: string; bruto: number; neto: number; primera: number; segunda: number; componentes: string; entrada: string | null; empresa_id: number | null }

salarios.get('/', async (c) => {
  const uid = c.get('usuario').id;
  const anio = Number(c.req.query('anio')) || Number(hoy().slice(0, 4));
  const [filas, suyas, enPlan, deudas] = await Promise.all([
    db.todos<FilaSalario>('SELECT * FROM salarios WHERE user_id = ? ORDER BY anio DESC, mes DESC, id DESC', [uid]), leerEmpresas(db, uid),
    db.todos<{ mes: string; empresa_id: number }>("SELECT DISTINCT mes, empresa_id FROM partidas WHERE user_id = ? AND tipo = 'ingreso' AND empresa_id IS NOT NULL", [uid]),
    db.todos('SELECT id, nombre, acreedor, cuota, cargo, saldo, tasa, empresa_id FROM deudas WHERE user_id = ? AND en_planilla = 1 AND activo = 1 ORDER BY acreedor, id', [uid]),
  ]);
  const empresas = await Promise.all(suyas.map(async (e) => {
    const rubros = await rubrosDe(db, uid, e.id);
    const ajustes = ajustesDe(e);
    const base = filas.filter((s) => s.empresa_id === e.id).map((s) => ({ anio: s.anio, mes: s.mes, bruto: aUnidades(s.bruto) }));
    return { ...e, rubros, ajustes, incentivos: calcularIncentivos(anio, base, rubros, ajustes.incentivos) };
  }));
  return c.json({
    anio, empresas, deudas, en_plan: enPlan.map((p) => `${p.mes}:${p.empresa_id}`),
    salarios: filas.map((s) => ({ ...s, componentes: JSON.parse(s.componentes) as unknown, entrada: s.entrada ? JSON.parse(s.entrada) as unknown : null })),
  });
});

/** Los rebajos de ley que le falten a la empresa, solo si la persona los pide. */
salarios.post('/rubros/sugeridos', async (c) => {
  const uid = c.get('usuario').id;
  const { empresa_id } = await leerCuerpo(c, z.object({ empresa_id: idEmpresa }));
  return c.json({ cantidad: await transaccion(async (t) => sugerirDeducciones(t, uid, await obtener<Empresa>(t, 'empresas', uid, empresa_id))) }, 201);
});

const decimal = z.number().min(-1e12).max(1e12);
const esquema = z.object({
  empresa_id: idEmpresa,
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
  const empresa = await q.uno<Empresa>('SELECT * FROM empresas WHERE id = ? AND user_id = ?', [d.empresa_id, uid]);
  if (!empresa) throw new ErrorApi(422, 'Escoja la empresa que le paga.');
  const suyas = await q.todos<{ id: number; nombre: string; acreedor: string; moneda: string }>('SELECT id, nombre, acreedor, moneda FROM deudas WHERE user_id = ?', [uid]);
  const deudas = new Map(d.entrada.deudas.map((x) => {
    const deuda = suyas.find((y) => y.id === x.id && y.moneda === 'CRC');
    // Una deuda que ya se borró conserva el nombre con el que salió en esta colilla.
    const nombre = deuda ? nombreDeduccion(deuda) : previa?.deudas?.find((y) => y.id === x.id)?.nombre;
    if (!nombre) throw new ErrorApi(422, 'Una de las deudas ya no existe.');
    return [x.id, { ...x, nombre, valor: aUnidades(aCentimos(x.valor)) }];
  }));
  const entrada: EntradaSalario = { ...d.entrada, deudas: [...deudas.values()] };
  const r = calcularSalario(entrada, await rubrosDe(q, uid, empresa.id), ajustesDe(empresa));
  const neto = aCentimos(r.neto);
  const primera = aCentimos(r.primera);
  const fila = {
    empresa_id: empresa.id, anio: d.anio, mes: d.mes, fecha_pago: d.fecha_pago, nota: d.nota, bruto: aCentimos(r.bruto), de_ley: aCentimos(r.de_ley),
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
    // Con varios trabajos la línea dice de cuál es; el nombre corto también cuenta, por si se creó cuando tenía uno solo.
    const empresas = await leerEmpresas(t, uid);
    const empresa = empresas.length > 1 ? empresas.find((e) => e.id === s.empresa_id)?.nombre : undefined;
    const pagos = pagosDeSalario(s, mes, await pagoDe(t, uid)).map((p) => {
      const nombre = (...x: (string | undefined)[]) => ['Salario', p.nombre, ...x, '(planilla)'].filter(Boolean).join(' ');
      return { ...p, corto: nombre(), nombre: nombre(empresa && `de ${empresa}`) };
    });
    // Si cambió cómo le pagan, las líneas de antes que no se han recibido se quitan para no contar el salario dos veces.
    const nombres = pagos.flatMap((p) => [p.corto, p.nombre]);
    await t.correr(`DELETE FROM partidas WHERE user_id = ? AND mes = ? AND tipo = 'ingreso' AND empresa_id = ? AND hecho = 0 AND nombre NOT IN (${nombres.map(() => '?').join(', ')})
      AND NOT EXISTS (SELECT 1 FROM movimientos m WHERE m.partida_id = partidas.id AND m.user_id = partidas.user_id)`, [uid, mes, s.empresa_id, ...nombres]);
    for (const { nombre, corto, monto: planeado, dia } of pagos) {
      if (planeado <= 0) continue;
      const previa = await t.uno<{ id: number }>("SELECT id FROM partidas WHERE user_id = ? AND mes = ? AND tipo = 'ingreso' AND empresa_id = ? AND nombre IN (?, ?)", [uid, mes, s.empresa_id, nombre, corto]);
      if (previa) await actualizar(t, 'partidas', uid, previa.id, { nombre, planeado });
      else await insertar(t, 'partidas', uid, { mes, tipo: 'ingreso', nombre, planeado, quincena: dia <= 15 ? 1 : 2, dia, empresa_id: s.empresa_id });
    }
  });
  return c.json({ mes });
});

const esquemaRubro = z.object({
  nombre: f.texto(80), clase: z.enum(['ingreso', 'deduccion']), calculo: z.enum(['porcentaje', 'fijo']), valor: z.number().min(0).max(1e12),
  de_ley: f.si, orden: z.number().int().min(0).max(9999), activo: f.si,
}).refine((d) => d.calculo !== 'porcentaje' || d.valor <= 100, { path: ['valor'], message: 'el porcentaje no puede pasar de 100' });
salarios.post('/rubros', async (c) => {
  const uid = c.get('usuario').id;
  const { empresa_id, ...d } = await leerCuerpo(c, z.object({ empresa_id: idEmpresa }).and(esquemaRubro));
  await verificarRefs(db, uid, [['empresas', empresa_id]]);
  return c.json({ id: await insertar(db, 'rubros', uid, { ...d, empresa_id }) }, 201);
});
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
salarios.put('/ajustes/:id', async (c) => {
  const uid = c.get('usuario').id;
  const d = await leerCuerpo(c, esquemaAjustes);
  try { calcularIncentivos(2026, [], [], d.incentivos); } catch (e) { throw new ErrorApi(422, (e as Error).message); }
  await actualizar(db, 'empresas', uid, idDe(c), { ajustes: JSON.stringify(d) });
  return c.json({ ok: true });
});
