// Cálculo de lo prestado: cuotas, interés, mora y reparto de cada abono. Montos en céntimos y tasas anuales en porcentaje.
//
// - Sin tasa no hay intereses de ningún tipo: todo abono baja la deuda.
// - Con tasa, la cuota es fija (sistema francés) y el interés corre sobre el capital con la convención 30/360, sin interés sobre interés.
// - Sobre el capital atrasado corre la mora en lugar del interés normal; si no hay tasa de mora, sigue corriendo el interés normal.
// - Cada abono cubre primero la mora, luego el interés y el resto baja el capital. Se recalcula siempre desde los abonos, en orden de fecha.
// - Lo que baja del capital se apunta a la cuota indicada y, si sobra, a la más vieja sin pagar. Un abono aparte no cubre la cuota que toca: rebaja las últimas.
import { fechaEnMes, fechaLarga, mesDe, sumarDias, sumarMeses } from './fechas.ts';

export const FORMAS = {
  libre: 'Sin fecha fija', unico: 'Un solo pago', semanal: 'Cada semana', quincenal: 'Cada quincena', mensual: 'Cada mes', dias: 'Cada cierta cantidad de días',
} as const;
export type Forma = keyof typeof FORMAS;
export const MAX_CUOTAS = 600;

export interface Condiciones {
  monto: number; tasa: number; tasa_mora: number; inicio: string; forma: Forma;
  /** Día desde el que rige la forma de pago. Los abonos anteriores ya bajaron la deuda que se reparte en cuotas. */
  plan_desde: string; primera: string;
  /** Se define una de las dos; la otra va en 0. */
  cuotas: number; cuota: number;
  dia1: number; dia2: number; cada: number;
}
export interface AbonoBase {
  id: number; fecha: string; monto: number;
  /** Cuota que paga; 0 si es un abono aparte, y sin indicar va a la más vieja pendiente. */
  cuota?: number | null;
}
export interface Cuota { numero: number; fecha: string; dias: number; pago: number; interes: number; capital: number; saldo: number }
export type EstadoCuota = 'pagada' | 'atrasada' | 'parcial' | 'pendiente';
/** `plan`: paga cuotas. `aparte`: rebaja las últimas. `antes`: es anterior a la forma de pago. `libre`: el préstamo no tiene cuotas. */
export type Destino = 'plan' | 'aparte' | 'antes' | 'libre';
export interface Reparto { mora: number; interes: number; capital: number; saldo: number; destino: Destino; cuotas: { numero: number; monto: number }[] }
export interface CuotaConEstado extends Cuota {
  estado: EstadoCuota;
  /** Lo recibido para esta cuota, con intereses, y lo que falta para completarla. */
  pagado: number; falta: number; abonos: { id: number; monto: number }[];
}
export interface EstadoPrestamo {
  saldo: number; interes: number; mora: number; total: number; abonado: number;
  vencido: number; cuotas_vencidas: number; dias_atraso: number; atrasado_desde: string; al_dia: number;
  proxima: { fecha: string; monto: number } | null; termina: string; interes_previsto: number;
  cuotas: CuotaConEstado[]; reparto: Record<number, Reparto>; sobra: number;
}

/** Días entre fechas con la convención 30/360. */
export function dias360(desde: string, hasta: string): number {
  if (hasta <= desde) return 0;
  const [a1, m1, d1] = desde.split('-').map(Number) as [number, number, number];
  const [a2, m2, d2] = hasta.split('-').map(Number) as [number, number, number];
  return (a2 - a1) * 360 + (m2 - m1) * 30 + Math.min(d2, 30) - Math.min(d1, 30);
}
export const diasEntre = (desde: string, hasta: string): number => Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000);
const interesDe = (capital: number, tasa: number, dias: number) => Math.round(capital * tasa * dias / 36_000);
const diasPeriodo = (c: Condiciones) => ({ libre: 0, unico: 0, semanal: 7, quincenal: 15, mensual: 30, dias: c.cada })[c.forma];

/** Primera fecha de pago que se sugiere: un periodo completo después de entregar el dinero. */
export function primeraSugerida(c: Pick<Condiciones, 'forma' | 'plan_desde' | 'dia1' | 'dia2' | 'cada'>): string {
  const mes = mesDe(c.plan_desde);
  if (c.forma === 'semanal') return sumarDias(c.plan_desde, 7);
  if (c.forma === 'dias') return sumarDias(c.plan_desde, c.cada || 1);
  if (c.forma !== 'quincenal') return fechaEnMes(sumarMeses(mes, 1), c.dia1);
  for (let m = mes; ; m = sumarMeses(m, 1)) {
    const f = [fechaEnMes(m, c.dia1), fechaEnMes(m, c.dia2)].find((x) => diasEntre(c.plan_desde, x) >= 15);
    if (f) return f;
  }
}
function siguiente(c: Condiciones, numero: number, anterior: string): string {
  if (c.forma === 'mensual') return fechaEnMes(sumarMeses(mesDe(c.primera), numero), c.dia1);
  if (c.forma !== 'quincenal') return sumarDias(anterior, diasPeriodo(c));
  for (let m = mesDe(anterior); ; m = sumarMeses(m, 1)) {
    const f = [fechaEnMes(m, c.dia1), fechaEnMes(m, c.dia2)].find((x) => x > anterior);
    if (f) return f;
  }
}

/** Cuotas previstas para repartir `base`. Devuelve null si la cuota no alcanza ni para el interés o si nunca se termina. */
export function armarCuotas(c: Condiciones, base = c.monto): Cuota[] | null {
  if (c.forma === 'libre' || base <= 0) return [];
  const primeros = dias360(c.plan_desde, c.primera);
  if (c.forma === 'unico') {
    const interes = interesDe(base, c.tasa, primeros);
    return [{ numero: 1, fecha: c.primera, dias: primeros, pago: base + interes, interes, capital: base, saldo: 0 }];
  }
  const dias = diasPeriodo(c);
  const i = c.tasa * dias / 36_000;
  const cuota = c.cuotas > 0 ? Math.round(i ? base * i / (1 - (1 + i) ** -c.cuotas) : base / c.cuotas) : c.cuota;
  if (cuota <= interesDe(base, c.tasa, dias)) return null;
  const filas: Cuota[] = [];
  let saldo = base;
  let fecha = c.primera;
  while (saldo > 0) {
    const numero = filas.length + 1;
    if (numero > MAX_CUOTAS) return null;
    if (numero > 1) fecha = siguiente(c, numero - 1, fecha);
    const normal = interesDe(saldo, c.tasa, dias);
    const capital = numero === c.cuotas ? saldo : Math.min(cuota - normal, saldo);
    // Si el primer pago queda más cerca o más lejos que un periodo, solo cambia el interés de ese pago.
    const reales = numero === 1 && Math.abs(primeros - dias) > 3 ? primeros : dias;
    const interes = reales === dias ? normal : interesDe(saldo, c.tasa, reales);
    saldo -= capital;
    filas.push({ numero, fecha, dias: reales, pago: capital + interes, interes, capital, saldo });
  }
  return filas;
}

function correr(c: Condiciones, abonos: AbonoBase[], al: string) {
  const orden = [...abonos].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id);
  const previos = c.plan_desde > c.inicio ? orden.filter((a) => a.fecha <= c.plan_desde) : [];
  const e = { saldo: c.monto, interes: 0, mora: 0, sobra: 0 };
  const reparto: Record<number, Reparto> = {};
  let cuotas: Cuota[] = [];
  /** Capital de cada cuota que ya está cubierto. */
  let cubierto: number[] = [];
  let cursor = c.inicio;
  /** Capital de las cuotas con fecha hasta `f` que sigue sin pagarse. */
  const vencidoAl = (f: string) => cuotas.reduce((t, x, n) => (x.fecha <= f ? t + x.capital - cubierto[n]! : t), 0);
  const repartir = (a: AbonoBase, capital: number, intereses: number) => {
    const aparte = a.cuota === 0;
    const orden = cuotas.map((_, n) => n);
    if (aparte) orden.reverse();
    const elegida = a.cuota ? orden.indexOf(a.cuota - 1) : -1;
    if (elegida > 0) orden.unshift(...orden.splice(elegida, 1));
    const partes: Reparto['cuotas'] = [];
    let queda = capital;
    for (const n of orden) {
      const parte = Math.min(queda, cuotas[n]!.capital - cubierto[n]!);
      if (parte <= 0) continue;
      cubierto[n]! += parte; queda -= parte;
      partes.push({ numero: n + 1, monto: parte });
    }
    // Los intereses del abono se muestran en la primera cuota que paga.
    if (intereses && !aparte) {
      if (partes[0]) partes[0].monto += intereses;
      else { const n = elegida >= 0 ? a.cuota! - 1 : cuotas.findIndex((x, k) => cubierto[k]! < x.capital); if (n >= 0) partes.push({ numero: n + 1, monto: intereses }); }
    }
    return partes;
  };
  /** Días de interés dentro de cada periodo: un periodo completo siempre cuenta lo mismo que en la tabla, aunque el mes tenga 28 o 31 días. */
  const diasTramo = (a: string, b: string) => {
    const n = cuotas.findIndex((x) => a < x.fecha);
    if (n < 0) return dias360(a, b);
    const { fecha, dias } = cuotas[n]!;
    const desde = n ? cuotas[n - 1]!.fecha : c.plan_desde;
    const hasta = (f: string) => (f >= fecha ? dias : Math.min(dias360(desde, f), dias));
    return hasta(b) - hasta(a);
  };
  const avanzar = (hasta: string) => {
    if (hasta <= cursor) return;
    const puntos = [cursor, ...cuotas.map((x) => x.fecha).filter((f) => f > cursor && f < hasta), hasta];
    for (let k = 1; k < puntos.length; k += 1) {
      const [a, b] = [puntos[k - 1]!, puntos[k]!];
      const dias = diasTramo(a, b);
      const vencido = c.tasa_mora ? Math.min(vencidoAl(a), e.saldo) : 0;
      e.interes += interesDe(e.saldo - vencido, c.tasa, dias);
      e.mora += interesDe(vencido, c.tasa_mora, dias);
    }
    cursor = hasta;
  };
  const aplicar = (a: AbonoBase, delPlan: boolean) => {
    avanzar(a.fecha);
    const mora = Math.min(a.monto, e.mora);
    const interes = Math.min(a.monto - mora, e.interes);
    const capital = Math.min(a.monto - mora - interes, e.saldo);
    e.mora -= mora; e.interes -= interes; e.saldo -= capital;
    e.sobra += a.monto - mora - interes - capital;
    const destino: Destino = !delPlan ? 'antes' : cuotas.length === 0 ? 'libre' : a.cuota === 0 ? 'aparte' : 'plan';
    reparto[a.id] = { mora, interes, capital, saldo: e.saldo, destino, cuotas: delPlan ? repartir(a, capital, mora + interes) : [] };
  };
  for (const a of previos) aplicar(a, false);
  avanzar(c.plan_desde < al ? c.plan_desde : al);
  cuotas = armarCuotas(c, e.saldo) ?? [];
  cubierto = cuotas.map(() => 0);
  for (const a of orden.slice(previos.length)) aplicar(a, true);
  avanzar(al);
  return { ...e, cuotas, cubierto, reparto, vencidoAl };
}

/** Estado de un préstamo a una fecha. */
export function estadoPrestamo(c: Condiciones, abonos: AbonoBase[], al: string): EstadoPrestamo {
  const r = correr(c, abonos, al);
  const vencido = Math.min(r.vencidoAl(sumarDias(al, -1)), r.saldo);
  const orden = [...abonos].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id);
  const cuotas = r.cuotas.map((x, n): CuotaConEstado => {
    const resta = x.capital - r.cubierto[n]!;
    const suyos = orden.flatMap((a) => r.reparto[a.id]!.cuotas.filter((y) => y.numero === x.numero).map((y) => ({ id: a.id, monto: y.monto })));
    const pagado = suyos.reduce((t, y) => t + y.monto, 0);
    const estado: EstadoCuota = resta <= 0 ? 'pagada' : x.fecha < al ? 'atrasada' : resta < x.capital ? 'parcial' : 'pendiente';
    return { ...x, estado, pagado, falta: resta <= 0 ? 0 : Math.max(x.pago - pagado, resta), abonos: suyos };
  });
  const atrasadas = cuotas.filter((x) => x.estado === 'atrasada');
  const proxima = cuotas.find((x) => x.estado === 'parcial' || x.estado === 'pendiente');
  // Lo que habría que pagar ese día: el capital vencido a esa fecha más el interés y la mora acumulados hasta entonces.
  const ese = proxima && correr(c, abonos, proxima.fecha);
  const montoProxima = ese ? Math.min(ese.vencidoAl(proxima.fecha), ese.saldo) + ese.interes + ese.mora : 0;
  return {
    saldo: r.saldo, interes: r.interes, mora: r.mora, total: r.saldo + r.interes + r.mora, abonado: abonos.reduce((t, a) => t + a.monto, 0),
    vencido, cuotas_vencidas: atrasadas.length, atrasado_desde: atrasadas[0]?.fecha ?? '', dias_atraso: atrasadas[0] ? diasEntre(atrasadas[0].fecha, al) : 0,
    al_dia: vencido ? vencido + r.interes + r.mora : r.mora,
    proxima: proxima ? { fecha: proxima.fecha, monto: montoProxima } : null, termina: (cuotas.findLast((x) => x.estado !== 'pagada') ?? cuotas.at(-1))?.fecha ?? '',
    interes_previsto: cuotas.reduce((t, x) => t + x.interes, 0), cuotas, reparto: r.reparto, sobra: r.sobra,
  };
}

/** Lo que hay que pagar hoy para completar una cuota: lo que le falta de capital más los intereses corridos. */
export function paraCubrir(c: Condiciones, e: EstadoPrestamo, numero: number): number {
  const x = e.cuotas[numero - 1];
  if (!x || x.estado === 'pagada') return 0;
  if (!c.tasa) return x.falta;
  const capital = Math.min(x.falta, x.capital);
  return e.cuotas.find((y) => y.estado !== 'pagada') === x ? capital + e.interes + e.mora : x.falta;
}
/** A qué corresponde un abono, en palabras: "Cuota 3 de 8", "Abono aparte". */
export function describirAbono(e: EstadoPrestamo, id: number): string {
  const r = e.reparto[id];
  if (!r || r.destino === 'libre') return 'Abono';
  if (r.destino === 'aparte') return 'Abono aparte';
  if (r.destino === 'antes' || !r.cuotas.length) return 'Abono anterior al plan';
  const n = r.cuotas.map((x) => x.numero).sort((a, b) => a - b);
  const seguidas = n.length > 2 && n.at(-1)! - n[0]! === n.length - 1;
  return `${n.length > 1 ? 'Cuotas' : 'Cuota'} ${seguidas ? `${n[0]} a ${n.at(-1)}` : n.length > 1 ? `${n.slice(0, -1).join(', ')} y ${n.at(-1)}` : n[0]} de ${e.cuotas.length}`;
}

/** Revisa que las condiciones tengan sentido junto con los abonos ya registrados. Devuelve el problema o null. */
export function revisarCondiciones(c: Condiciones, abonos: AbonoBase[] = []): string | null {
  if (abonos.some((a) => a.fecha < c.inicio)) return 'Hay abonos con fecha anterior al préstamo.';
  if (c.plan_desde < c.inicio) return 'La forma de pago no puede empezar antes del préstamo.';
  if (c.forma !== 'libre') {
    if (!c.primera) return 'Indique la fecha del primer pago.';
    if (c.primera < c.plan_desde) return 'El primer pago no puede ser antes de que rija la forma de pago.';
  }
  if (c.forma === 'dias' && c.cada < 1) return 'Indique cada cuántos días paga.';
  if (c.forma === 'quincenal' && c.dia1 >= c.dia2) return 'El primer día de pago de la quincena debe ser menor que el segundo.';
  if (c.forma !== 'libre' && c.forma !== 'unico') {
    if ((c.cuotas > 0) === (c.cuota > 0)) return 'Indique cuántas cuotas son o de cuánto es cada una.';
    if (!armarCuotas(c)) return c.tasa ? 'Con esa cuota no se termina de pagar: no alcanza para el interés o son demasiadas cuotas.' : `Son más de ${MAX_CUOTAS} cuotas. Suba el monto de cada una.`;
  }
  const { sobra } = estadoPrestamo(c, abonos, abonos.reduce((f, a) => (a.fecha > f ? a.fecha : f), c.inicio));
  return sobra > 0 ? 'Los abonos superan lo que debía a esa fecha.' : null;
}

const DIAS_SEMANA = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];
/** Forma de pago en palabras: "Cada mes, el día 30". */
export function describirForma(c: Pick<Condiciones, 'forma' | 'primera' | 'dia1' | 'dia2' | 'cada'>): string {
  switch (c.forma) {
    case 'libre': return 'Sin fecha fija';
    case 'unico': return `Un solo pago, el ${fechaLarga(c.primera)}`;
    case 'semanal': return `Cada semana, los ${DIAS_SEMANA[new Date(`${c.primera}T00:00:00Z`).getUTCDay()]}`;
    case 'quincenal': return `Cada quincena, los días ${c.dia1} y ${c.dia2}`;
    case 'mensual': return `Cada mes, el día ${c.dia1}`;
    case 'dias': return `Cada ${c.cada} días`;
  }
}

/** Tasas anuales máximas del Banco Central para el II semestre de 2026 (Ley 9859). Cambian cada semestre. */
export const TOPE_LEGAL = { hasta: '2026-12-31', periodo: 'II semestre de 2026', umbral: 69_330_000, CRC: { general: 36.48, micro: 51.51 }, USD: { general: 30.11, micro: 42.65 } } as const;
/** Aviso sobre el máximo legal; null si la tasa está dentro. Solo se conoce para colones y, en dólares, con el monto en colones. */
export function avisoTope(moneda: string, montoCrc: number, tasa: number, hoyIso: string): string | null {
  if (!(tasa > 0) || (moneda !== 'CRC' && moneda !== 'USD')) return null;
  const tope = TOPE_LEGAL[moneda][montoCrc <= TOPE_LEGAL.umbral ? 'micro' : 'general'];
  if (tasa <= tope) return null;
  const n = tope.toLocaleString('es-CR', { minimumFractionDigits: 2 });
  return `Supera el máximo legal de ${n} % anual que rigió en el ${TOPE_LEGAL.periodo} (Ley 9859).${hoyIso > TOPE_LEGAL.hasta ? ' Confirme el vigente en el Banco Central.' : ''}`;
}
