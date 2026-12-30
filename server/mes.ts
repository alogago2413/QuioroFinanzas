import { aplicarDepositos, calendarioAhorro, type Cuota, type Frecuencia } from '../shared/ahorros.ts';
import type { Moneda } from '../shared/dinero.ts';
import { diaDe, hoy, mesDe } from '../shared/fechas.ts';
import { type FormaPago, type Pago, periodosDe, tocaEn } from '../shared/periodos.ts';
import { resumirMes, type MovimientoMes, type Pendiente, type MovimientoPlan, type Partida, type ResumenMes, type TipoPartida } from '../shared/presupuesto.ts';
import { simple } from '../shared/trabajo.ts';
import { db, type Consultas } from './db.ts';
import { actualizar, insertar } from './crud.ts';
import { calendario, pagoDe } from './pago.ts';

export interface Ahorro {
  id: number; nombre: string; meta: number; inicial: number; cuota: number; frecuencia: Frecuencia; dia1: number; dia2: number;
  inicio: string; fin: string; color: number; activo: number; nota: string;
}
export interface AhorroMovimiento { id: number; ahorro_id: number; fecha: string; monto: number; fecha_cuota: string | null; partida_id: number | null; nota: string }
export interface AhorroCompleto extends Ahorro { saldo: number; cuotas: Cuota[]; movimientos: AhorroMovimiento[] }

export async function listarAhorros(q: Consultas, uid: number): Promise<AhorroCompleto[]> {
  const ahorros = (await q.todos<Ahorro & { semanas: number }>('SELECT * FROM ahorros WHERE user_id = ? ORDER BY activo DESC, fin, id', [uid]))
    .map(({ semanas, ...a }): Ahorro => ({ ...a, frecuencia: a.frecuencia === 'semanal' && semanas === 2 ? 'bisemanal' : a.frecuencia }));
  const movs = await q.todos<AhorroMovimiento>('SELECT * FROM ahorro_movimientos WHERE user_id = ? ORDER BY fecha DESC, id DESC', [uid]);
  return ahorros.map((a) => {
    const movimientos = movs.filter((m) => m.ahorro_id === a.id);
    return { ...a, movimientos, saldo: a.inicial + movimientos.reduce((t, m) => t + m.monto, 0), cuotas: aplicarDepositos(calendarioAhorro(a), movimientos) };
  });
}

export interface FilaPartida { id: number; mes: string; tipo: TipoPartida; ref_id: number | null; sobre: number; nombre: string; categoria_id: number | null; planeado: number; quincena: 1 | 2; dia: number; hecho: number; extra: number }
type Nueva = Omit<FilaPartida, 'id' | 'mes' | 'hecho' | 'extra'>;

interface Fijo { id: number; nombre: string; categoria_id?: number | null; sobre?: number; monto: number; quincena: 1 | 2; dia: number; monto2?: number; dia2?: number; cada_pago?: number; cada_meses?: number; activo?: number; desde?: string; hasta?: string | null }
const quincenaDel = (dia: number): 1 | 2 => (dia <= 15 ? 1 : 2);
/** Lo que se repite con cada pago lleva una línea por día de pago; un gasto en dos partes, una en cada quincena.
 *  Lo que se paga cada varios meses no lleva ninguna en los meses que no le toca. */
function partesDe(g: Fijo, mes: string, pago: Pago): { planeado: number; quincena: 1 | 2; dia: number }[] {
  if (!tocaEn(g, mes)) return [];
  if (g.cada_pago && !g.sobre && pago.forma !== 'mensual') return periodosDe(mes, pago).map(({ paga }) => ({ planeado: g.monto, quincena: quincenaDel(paga), dia: paga }));
  return [{ planeado: g.monto, quincena: g.quincena, dia: g.dia }, ...(g.monto2 && !g.sobre ? [{ planeado: g.monto2, quincena: 2 as const, dia: g.dia2 || 30 }] : [])];
}

/** Lleva el cambio de un ingreso o gasto fijo a los presupuestos abiertos, del mes en curso en adelante.
 *  No toca donde ya hay algo pagado; al editar, tampoco lo que la persona ajustó a mano en ese mes. */
export async function cambiarEnPresupuestos(q: Consultas, uid: number, tipo: 'ingreso' | 'gasto', antes: Fijo, despues: Omit<Fijo, 'id'> | null): Promise<number> {
  if (despues && !despues.activo) return 0;
  const pago = await pagoDe(q, uid);
  const lineas = await q.todos<FilaPartida & { pagos: number }>(
    `SELECT p.*, (SELECT COUNT(*) FROM movimientos m WHERE m.partida_id = p.id AND m.user_id = p.user_id) pagos FROM partidas p
     JOIN meses x ON x.user_id = p.user_id AND x.mes = p.mes AND x.cerrado = 0
     WHERE p.user_id = ? AND p.tipo = ? AND p.ref_id = ? AND p.mes >= ? ORDER BY p.quincena, p.dia, p.id`, [uid, tipo, antes.id, mesDe(hoy())]);
  const firma = (l: { planeado: number; quincena: number; dia: number }[]) => l.map((x) => `${x.planeado}:${x.quincena}:${x.dia}`).sort().join();
  /** Deja en el mes las líneas que le corresponden, usando primero las que ya están. Devuelve cuántas son. */
  const escribir = async (mes: string, suyas: FilaPartida[]): Promise<number> => {
    const nuevas = despues ? partesDe({ ...despues, id: antes.id }, mes, pago) : [];
    for (const [i, parte] of nuevas.entries()) {
      const datos = { nombre: despues!.nombre, categoria_id: despues!.categoria_id ?? null, sobre: despues!.sobre ? 1 : 0, ...parte };
      if (suyas[i]) await actualizar(q, 'partidas', uid, suyas[i].id, datos);
      else await insertar(q, 'partidas', uid, { mes, tipo, ref_id: antes.id, ...datos });
    }
    return nuevas.length;
  };
  let cantidad = 0;
  for (const [mes, suyas] of Map.groupBy(lineas, (p) => p.mes)) {
    if (suyas.some((p) => p.hecho || p.pagos)) continue;
    if (despues && (firma(suyas) !== firma(partesDe(antes, mes, pago)) || (tipo === 'ingreso' && ((despues.desde && despues.desde > mes) || (despues.hasta && despues.hasta < mes))))) continue;
    const cuantas = await escribir(mes, suyas);
    for (const sobra of suyas.slice(cuantas)) await q.correr('DELETE FROM partidas WHERE id = ? AND user_id = ?', [sobra.id, uid]);
    cantidad += 1;
  }
  // Si cambió cada cuánto se paga, puede tocar en meses donde antes no tocaba.
  if (despues && tipo === 'gasto') {
    for (const { mes } of await q.todos<{ mes: string }>('SELECT mes FROM meses WHERE user_id = ? AND cerrado = 0 AND mes >= ? ORDER BY mes', [uid, mesDe(hoy())])) {
      if (tocaEn(antes, mes) || !tocaEn(despues, mes) || lineas.some((p) => p.mes === mes)) continue;
      await escribir(mes, []);
      cantidad += 1;
    }
  }
  return cantidad;
}

/** Un ingreso o gasto fijo recién creado desde un mes entra también en los presupuestos abiertos que siguen.
 *  Si en alguno ya hay una línea que se llama igual, ese se deja como está. */
export async function llevarALosSiguientes(q: Consultas, uid: number, tipo: 'ingreso' | 'gasto', id: number, mes: string): Promise<void> {
  const fijo = await q.uno<Fijo>(`SELECT * FROM ${tipo === 'ingreso' ? 'ingresos' : 'gastos_fijos'} WHERE id = ? AND user_id = ?`, [id, uid]);
  if (!fijo) return;
  const pago = await pagoDe(q, uid);
  const siguientes = await q.todos<{ mes: string }>('SELECT mes FROM meses WHERE user_id = ? AND cerrado = 0 AND mes > ? ORDER BY mes', [uid, mes]);
  for (const { mes: otro } of siguientes) {
    const lineas = await q.todos<{ nombre: string }>('SELECT nombre FROM partidas WHERE user_id = ? AND mes = ? AND tipo = ?', [uid, otro, tipo]);
    if (lineas.some((l) => simple(l.nombre) === simple(fijo.nombre))) continue;
    for (const parte of partesDe(fijo, otro, pago)) await insertar(q, 'partidas', uid, { mes: otro, tipo, ref_id: id, nombre: fijo.nombre, categoria_id: fijo.categoria_id ?? null, sobre: fijo.sobre ?? 0, ...parte });
  }
}

/** Partidas que corresponden al mes según los catálogos. */
async function partidasDeCatalogo(q: Consultas, uid: number, mes: string): Promise<Nueva[]> {
  const nuevas: Nueva[] = [];
  const base = { sobre: 0, categoria_id: null };
  const pago = await pagoDe(q, uid);
  const { periodos, deFecha } = calendario(mes, pago);
  for (const i of await q.todos<Fijo>(
    'SELECT * FROM ingresos WHERE user_id = ? AND activo = 1 AND desde <= ? AND (hasta IS NULL OR hasta >= ?) ORDER BY quincena, dia', [uid, mes, mes])) {
    for (const parte of partesDe(i, mes, pago)) nuevas.push({ ...base, tipo: 'ingreso', ref_id: i.id, nombre: i.nombre, ...parte });
  }
  for (const g of await q.todos<Fijo & { categoria_id: number | null; sobre: number }>(
    'SELECT * FROM gastos_fijos WHERE user_id = ? AND activo = 1 ORDER BY quincena, dia', [uid])) {
    const comun = { tipo: 'gasto' as const, ref_id: g.id, nombre: g.nombre, categoria_id: g.categoria_id, sobre: g.sobre };
    for (const parte of partesDe(g, mes, pago)) nuevas.push({ ...comun, ...parte });
  }
  for (const d of await q.todos<{ id: number; nombre: string; cuota: number; saldo: number; dia: number; moneda: string }>(
    "SELECT * FROM deudas WHERE user_id = ? AND activo = 1 AND en_presupuesto = 1 AND en_planilla = 0 AND cuota > 0 AND saldo > 0 AND moneda = 'CRC' AND substr(inicio, 1, 7) <= ? ORDER BY dia", [uid, mes])) {
    nuevas.push({ ...base, tipo: 'deuda', ref_id: d.id, nombre: d.nombre, planeado: d.cuota, quincena: quincenaDel(d.dia), dia: d.dia });
  }
  for (const a of (await listarAhorros(q, uid)).filter((x) => x.activo && x.cuota > 0)) {
    for (const { n } of periodos) {
      const cuotas = a.cuotas.filter((c) => c.mes === mes && deFecha(c.fecha) === n);
      const dia = cuotas[0] && diaDe(cuotas[0].fecha);
      if (dia) nuevas.push({ ...base, tipo: 'ahorro', ref_id: a.id, nombre: a.nombre, planeado: cuotas.length * a.cuota, quincena: quincenaDel(dia), dia });
    }
  }
  return nuevas;
}

/** Lo que tocaría pagar y recibir en un mes que todavía no tiene presupuesto, según lo fijo. */
export async function previstoDe(uid: number, mes: string, hoyIso = hoy()): Promise<Pendiente[]> {
  const pago = await pagoDe(db, uid);
  const { periodos, deLinea } = calendario(mes, pago);
  const partidas = (await partidasDeCatalogo(db, uid, mes)).map((p, i): Partida => ({ ...p, id: -1 - i, sobre: Boolean(p.sobre), hecho: false, extra: false, real: 0, real_en: periodos.map(() => 0), registros: 0, periodo: deLinea(p) }));
  return resumirMes(mes, hoyIso, partidas, [], false, 0, periodos).pendientes;
}

/** Agrega al mes lo que falte del catálogo. No toca lo que ya está. */
export async function traerCatalogo(q: Consultas, uid: number, mes: string): Promise<number> {
  const { deLinea } = calendario(mes, await pagoDe(q, uid));
  const clave = (p: { tipo: string; ref_id: number | null; quincena: number; dia: number }) => `${p.tipo}:${p.ref_id}:${deLinea(p)}`;
  const actuales = await q.todos<FilaPartida>('SELECT * FROM partidas WHERE user_id = ? AND mes = ?', [uid, mes]);
  const conRef = new Set(actuales.filter((p) => p.ref_id).map((p) => `${p.tipo}:${p.ref_id}`));
  const vistas = new Set(actuales.map(clave));
  const deCatalogo = await partidasDeCatalogo(q, uid, mes);
  const suma = (l: { tipo: string; ref_id: number | null; planeado: number }[], id: number | null) => l.reduce((t, x) => t + (x.tipo === 'ahorro' && x.ref_id === id ? x.planeado : 0), 0);
  let cantidad = 0;
  for (const p of deCatalogo) {
    // Si cambió cómo le pagan, el ahorro puede estar ya completo con las líneas de antes.
    if (p.tipo === 'ahorro' && suma(actuales, p.ref_id) >= suma(deCatalogo, p.ref_id)) continue;
    // Un ingreso o gasto que la persona movió de quincena no se vuelve a agregar.
    if (vistas.has(clave(p)) || (p.tipo !== 'ahorro' && conRef.has(`${p.tipo}:${p.ref_id}`))) continue;
    await insertar(q, 'partidas', uid, { mes, ...p });
    cantidad += 1;
  }
  return cantidad;
}

/** Al crear el presupuesto de un mes que ya tenía pagos, cada uno vuelve a la línea que se llama igual. Sin esto
 *  contarían dos veces: como extra y como pendiente. Una deuda se reconoce por el pago que anotó, y un ahorro por su depósito. */
export async function ligarSueltos(q: Consultas, uid: number, mes: string): Promise<void> {
  const lineas = await q.todos<FilaPartida>('SELECT * FROM partidas WHERE user_id = ? AND mes = ? ORDER BY quincena, dia, id', [uid, mes]);
  const usadas = new Set<number>();
  const { deLinea, deFecha } = calendario(mes, await pagoDe(q, uid));
  const elegir = (suyas: FilaPartida[], fecha: string): number | undefined => {
    const suya = (x: FilaPartida) => deLinea(x) === deFecha(fecha);
    // Con varias líneas iguales, una por quincena o por semana, se llena primero la de su fecha y luego la que siga libre.
    const p = suyas.find((x) => !usadas.has(x.id) && suya(x)) ?? suyas.find((x) => !usadas.has(x.id)) ?? suyas.find(suya) ?? suyas[0];
    if (p) usadas.add(p.id);
    return p?.id;
  };
  for (const m of await q.todos<{ id: number; tipo: TipoPartida; fecha: string; comercio: string; deuda_id: number | null }>(
    `SELECT m.id, m.tipo, m.fecha, m.comercio, (SELECT d.deuda_id FROM deuda_pagos d WHERE d.movimiento_id = m.id AND d.user_id = m.user_id) deuda_id
     FROM movimientos m WHERE m.user_id = ? AND m.mes = ? AND m.partida_id IS NULL AND m.en_presupuesto = 1 AND m.tipo <> 'transferencia' ORDER BY m.fecha, m.id`, [uid, mes])) {
    const nombre = simple(m.comercio);
    const id = elegir(lineas.filter((p) => (m.deuda_id ? p.tipo === 'deuda' && p.ref_id === m.deuda_id : nombre && p.tipo === m.tipo && simple(p.nombre) === nombre)), m.fecha);
    if (id) await q.correr('UPDATE movimientos SET partida_id = ? WHERE id = ? AND user_id = ?', [id, m.id, uid]);
  }
  for (const a of await q.todos<AhorroMovimiento>('SELECT * FROM ahorro_movimientos WHERE user_id = ? AND substr(fecha, 1, 7) = ? AND partida_id IS NULL AND monto > 0 ORDER BY fecha, id', [uid, mes])) {
    const id = elegir(lineas.filter((p) => p.tipo === 'ahorro' && p.ref_id === a.ahorro_id), a.fecha_cuota ?? a.fecha);
    if (id) await q.correr('UPDATE ahorro_movimientos SET partida_id = ? WHERE id = ? AND user_id = ?', [id, a.id, uid]);
  }
}

export interface DatosMes {
  mes: string; existe: boolean; cerrado: boolean; nota: string; forma: FormaPago; partidas: Partida[]; resumen: ResumenMes;
  movimientos: MovimientoPlan[];
}
interface FilaMov { id: number; tipo: 'gasto' | 'ingreso'; fecha: string; comercio: string; monto_crc: number; moneda: Moneda; categoria_id: number | null; cuenta_id: number | null; partida_id: number | null }

/** Une el plan con lo ocurrido. Una compra cuenta en su partida si está ligada; si no, en el sobre de su
 *  categoría; y si no hay sobre, queda como gasto extra. */
export async function cargarMes(uid: number, mes: string, hoyIso = hoy()): Promise<DatosMes> {
  const [cabecera, filas, movs, ahorros, pago] = await Promise.all([
    db.uno<{ cerrado: number; nota: string; inicial: number }>('SELECT cerrado, nota, inicial FROM meses WHERE user_id = ? AND mes = ?', [uid, mes]),
    db.todos<FilaPartida>('SELECT * FROM partidas WHERE user_id = ? AND mes = ? ORDER BY quincena, dia, id', [uid, mes]),
    db.todos<FilaMov>("SELECT id, tipo, fecha, comercio, monto_crc, moneda, categoria_id, cuenta_id, partida_id FROM movimientos WHERE user_id = ? AND mes = ? AND en_presupuesto = 1 AND tipo <> 'transferencia' ORDER BY fecha, id", [uid, mes]),
    db.todos<AhorroMovimiento>('SELECT * FROM ahorro_movimientos WHERE user_id = ? AND substr(fecha, 1, 7) = ? ORDER BY fecha, id', [uid, mes]),
    pagoDe(db, uid),
  ]);
  const { periodos, deLinea, deFecha } = calendario(mes, pago);
  const partidas = new Map<number, Partida>(filas.map((f) => [f.id, {
    id: f.id, tipo: f.tipo, sobre: Boolean(f.sobre), nombre: f.nombre, categoria_id: f.categoria_id, ref_id: f.ref_id,
    planeado: f.planeado, quincena: f.quincena, dia: f.dia, hecho: Boolean(f.hecho), extra: Boolean(f.extra), real: 0, periodo: deLinea(f), real_en: periodos.map(() => 0), registros: 0,
  }]));
  const sobres = new Map<number, Partida>();
  for (const p of partidas.values()) if (p.sobre && p.categoria_id && !sobres.has(p.categoria_id)) sobres.set(p.categoria_id, p);
  const sumar = (p: Partida, monto: number, fecha: string) => {
    p.real += monto;
    p.registros += 1;
    p.real_en[deFecha(fecha) - 1]! += monto;
  };
  const periodo = (p: Partida | undefined, fecha: string) => (p && !p.sobre ? p.periodo : deFecha(fecha));
  const detalle: MovimientoPlan[] = [];
  const movimientos: MovimientoMes[] = [];
  for (const m of movs) {
    const partida = (m.partida_id ? partidas.get(m.partida_id) : undefined) ?? (m.tipo === 'gasto' && m.categoria_id ? sobres.get(m.categoria_id) : undefined);
    if (partida) sumar(partida, m.monto_crc, m.fecha);
    detalle.push({ id: m.id, tipo: m.tipo, fecha: m.fecha, nombre: m.comercio, monto: m.monto_crc, moneda: m.moneda, categoria_id: m.categoria_id, cuenta_id: m.cuenta_id, partida_id: partida?.id ?? null });
    movimientos.push({ fecha: m.fecha, monto: m.monto_crc, signo: m.tipo === 'ingreso' ? 1 : -1, tipo: m.tipo, extra: !partida, periodo: periodo(partida, m.fecha) });
  }
  for (const a of ahorros) {
    const partida = a.partida_id ? partidas.get(a.partida_id) : undefined;
    if (partida) sumar(partida, a.monto, a.fecha);
    detalle.push({ id: a.id, tipo: 'ahorro', fecha: a.fecha, nombre: a.nota, monto: a.monto, moneda: 'CRC', categoria_id: null, cuenta_id: null, partida_id: partida?.id ?? null });
    movimientos.push({ fecha: a.fecha, monto: Math.abs(a.monto), signo: a.monto > 0 ? -1 : 1, tipo: 'ahorro', extra: !partida, periodo: periodo(partida, a.fecha) });
  }
  const lista = [...partidas.values()];
  return {
    mes, existe: Boolean(cabecera), cerrado: Boolean(cabecera?.cerrado), nota: cabecera?.nota ?? '', forma: pago.forma, partidas: lista,
    resumen: resumirMes(mes, hoyIso, lista, movimientos, Boolean(cabecera?.cerrado), cabecera?.inicial ?? 0, periodos),
    movimientos: detalle,
  };
}
