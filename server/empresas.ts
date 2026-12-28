import { AJUSTES_INICIALES, type AjustesPlanilla, type Rubro } from '../shared/planilla.ts';
import { rebajosDe, REBAJOS_PENSION, simple, trabajoConocido, type Pension, type Rebajo, type Sector } from '../shared/trabajo.ts';
import { insertar } from './crud.ts';
import type { Consultas } from './db.ts';
import { ErrorApi } from './errores.ts';

export interface Empresa { id: number; nombre: string; sector: Sector; pension: Pension; puesto: string; activo: number; ajustes: string }
export interface DatosEmpresa { nombre: string; sector: Sector; pension: Pension; puesto: string; activo: number }
const ESCOLAR = 'salario_escolar';

/** El salario escolar es solo del sector público: en una empresa privada no existe, aunque venga guardado. */
export function ajustesDe(e: Pick<Empresa, 'sector' | 'ajustes'>): AjustesPlanilla {
  const a = { ...AJUSTES_INICIALES, ...(e.ajustes ? JSON.parse(e.ajustes) as Partial<AjustesPlanilla> : {}) };
  const incentivos = e.ajustes ? a.incentivos : a.incentivos.map((i) => (i.id === ESCOLAR ? { ...i, activo: true } : i));
  if (e.sector === 'publica') return { ...a, incentivos };
  return { ...a, incentivos: incentivos.filter((i) => i.id !== ESCOLAR).map((i) => ({ ...i, incluye: i.incluye.filter((x) => x !== ESCOLAR) })) };
}
export async function rubrosDe(q: Consultas, uid: number, empresa: number): Promise<Rubro[]> {
  const filas = await q.todos<Omit<Rubro, 'de_ley' | 'es_base' | 'activo'> & { de_ley: number; es_base: number; activo: number }>(
    'SELECT * FROM rubros WHERE user_id = ? AND empresa_id = ? ORDER BY orden, id', [uid, empresa]);
  return filas.map((r) => ({ ...r, de_ley: Boolean(r.de_ley), es_base: Boolean(r.es_base), activo: Boolean(r.activo) }));
}
export const leerEmpresas = (q: Consultas, uid: number) => q.todos<Empresa>('SELECT * FROM empresas WHERE user_id = ? ORDER BY activo DESC, id', [uid]);

/** Nombre oficial si es un lugar conocido, y sin repetir. En lo privado siempre se cotiza con la CCSS. */
async function normal(q: Consultas, uid: number, d: DatosEmpresa, id = 0): Promise<DatosEmpresa> {
  const lugar = trabajoConocido(d.nombre);
  const nombre = lugar?.sector === d.sector ? lugar.nombre : d.nombre;
  if ((await leerEmpresas(q, uid)).some((e) => e.id !== id && simple(e.nombre) === simple(nombre))) throw new ErrorApi(409, 'Ya tiene una empresa con ese nombre.');
  return { ...d, nombre, pension: d.sector === 'privada' ? 'ccss' : d.pension };
}
const agregarRebajo = (q: Consultas, uid: number, empresa_id: number, r: Rebajo) => insertar(q, 'rubros', uid, { ...r, empresa_id, clase: 'deduccion', de_ley: 1 });

/** Agrega los rebajos de ley que falten. No toca los que ya tiene. */
export async function sugerirDeducciones(q: Consultas, uid: number, e: Pick<Empresa, 'id' | 'nombre' | 'pension'>): Promise<number> {
  const tiene = new Set((await rubrosDe(q, uid, e.id)).map((r) => simple(r.nombre)));
  const faltan = rebajosDe(e.nombre, e.pension).filter((r) => !tiene.has(simple(r.nombre)));
  for (const r of faltan) await agregarRebajo(q, uid, e.id, r);
  return faltan.length;
}
export async function crearEmpresa(q: Consultas, uid: number, datos: DatosEmpresa): Promise<number> {
  const d = await normal(q, uid, datos);
  const id = await insertar(q, 'empresas', uid, { ...d });
  await insertar(q, 'rubros', uid, { empresa_id: id, nombre: 'Salario base', clase: 'ingreso', calculo: 'fijo', valor: 0, es_base: 1, orden: 1 });
  await sugerirDeducciones(q, uid, { id, nombre: d.nombre, pension: d.pension });
  return id;
}
/** Al cambiar de régimen se apagan los rebajos del anterior y se encienden los del nuevo. Las colillas ya guardadas no cambian. */
export async function editarEmpresa(q: Consultas, uid: number, e: Empresa, datos: DatosEmpresa): Promise<void> {
  const d = await normal(q, uid, datos, e.id);
  await q.correr('UPDATE empresas SET nombre = ?, sector = ?, pension = ?, puesto = ?, activo = ? WHERE id = ? AND user_id = ?', [d.nombre, d.sector, d.pension, d.puesto, d.activo, e.id, uid]);
  if (d.sector === 'publica' && e.sector === 'privada' && e.ajustes) {
    const a = JSON.parse(e.ajustes) as AjustesPlanilla;
    const escolar = AJUSTES_INICIALES.incentivos.find((i) => i.id === ESCOLAR)!;
    a.incentivos = [...a.incentivos.filter((i) => i.id !== ESCOLAR), { ...escolar, activo: true, incluye: escolar.incluye.filter((x) => a.incentivos.some((i) => i.id === x)) }];
    await q.correr('UPDATE empresas SET ajustes = ? WHERE id = ? AND user_id = ?', [JSON.stringify(a), e.id, uid]);
  }
  if (d.pension === e.pension) return;
  const rubros = await rubrosDe(q, uid, e.id);
  const iguales = (r: Rebajo) => rubros.filter((x) => simple(x.nombre) === simple(r.nombre));
  const encender = (id: number, activo: number) => q.correr('UPDATE rubros SET activo = ? WHERE id = ? AND user_id = ?', [activo, id, uid]);
  for (const r of REBAJOS_PENSION[e.pension]) for (const x of iguales(r)) await encender(x.id, 0);
  for (const r of REBAJOS_PENSION[d.pension]) {
    const suyos = iguales(r);
    for (const x of suyos) await encender(x.id, 1);
    if (!suyos.length) await agregarRebajo(q, uid, e.id, r);
  }
}
