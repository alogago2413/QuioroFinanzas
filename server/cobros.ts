// Correos y mensajes a quien debe: recordatorios según la forma de pago de cada préstamo, comprobantes y estados de cuenta.
import { formatoDinero, type Moneda } from '../shared/dinero.ts';
import { fechaLarga, horaLocal, hoy, sumarDias } from '../shared/fechas.ts';
import { describirAbono, diasEntre } from '../shared/prestamos.ts';
import { cuadro, destacado, ficha, parrafo, plantilla, recuadro, subtitulo, type Tono } from './correo-html.ts';
import { enviarCorreo, type Correo, type Enviar } from './correo.ts';
import { insertar } from './crud.ts';
import { db } from './db.ts';
import { leerPrestamista, prestamosDe, type Abono, type Deudor, type PrestamoConEstado } from './prestamos.ts';
import { cuando, HORA } from './recordatorios.ts';

export type TipoCorreo = 'recordatorio' | 'estado' | 'comprobante';
interface Quien { id: number; nombre: string; correo: string }
/** Lo que se dice de un préstamo en un recordatorio. */
interface Renglon { titulo: string; moneda: Moneda; valor: number; frase: string; detalle: string[]; estado: { texto: string; tono: Tono }; cobro: boolean }
export type CorreoDeudor = Correo & { mensaje: string };

/** Lo que se le debe pedir hoy de un préstamo, o null si nada se le puede cobrar todavía. */
function porCobrar(p: PrestamoConEstado, hoyIso: string, dias: number): Renglon | null {
  const { estado: e } = p;
  const m = (v: number) => formatoDinero(v, p.moneda);
  const cerca = e.proxima && diasEntre(hoyIso, e.proxima.fecha) <= dias ? e.proxima : null;
  if (!cerca && !e.vencido) return null;
  const atraso = e.vencido ? `${e.cuotas_vencidas === 1 ? 'un pago atrasado' : `${e.cuotas_vencidas} pagos atrasados`} desde el ${fechaLarga(e.atrasado_desde)}` : '';
  return {
    titulo: p.concepto, moneda: p.moneda, valor: cerca ? cerca.monto : e.al_dia, cobro: true, frase: cerca ? cuando(cerca.fecha, hoyIso).toLowerCase() : atraso,
    estado: { texto: cerca ? cuando(cerca.fecha, hoyIso) : 'Pago atrasado', tono: e.vencido || cerca?.fecha === hoyIso ? 'alerta' : 'aviso' },
    detalle: [...(atraso ? [`Hay ${atraso}${cerca ? `, por ${m(e.al_dia)}. El monto ya lo incluye` : ''}.`] : []), ...(e.mora ? [`Incluye ${m(e.mora)} de interés por atraso.`] : []), `Saldo total del préstamo: ${m(e.total)}.`],
  };
}
/** Un préstamo sin pagos cerca: solo se dice cuánto queda. */
const sinFecha = (p: PrestamoConEstado): Renglon => ({
  titulo: p.concepto, moneda: p.moneda, valor: p.estado.total, cobro: false, frase: 'por pagar en total', estado: { texto: 'Pendiente', tono: 'gris' },
  detalle: p.estado.proxima ? [`Próximo pago: ${formatoDinero(p.estado.proxima.monto, p.moneda)}, el ${fechaLarga(p.estado.proxima.fecha)}.`] : [],
});
const primerNombre = (n: string) => n.trim().split(/\s+/)[0]!;
/** Suma por moneda: nunca se mezclan. */
function totales<T extends { moneda: Moneda }>(lista: T[], valor: (x: T) => number): string {
  return [...Map.groupBy(lista, (x) => x.moneda)].map(([moneda, l]) => formatoDinero(l.reduce((t, x) => t + valor(x), 0), moneda)).join(' y ');
}

interface Carta { asunto: string; titulo: string; bajada: string; /** Con `n` se resalta: en WhatsApp va entre asteriscos. */ dice: (n: (t: string) => string) => string[]; intro: string; html: string; nota?: string; pidePago: boolean }
/** Una carta de quien prestó a quien debe: habla en primera persona y va firmada, no como una empresa. */
async function armar(u: Quien, d: Deudor, c: Carta, mensaje = ''): Promise<CorreoDeudor> {
  const { como_pagar, telefono } = await leerPrestamista(u.id);
  const pagar = c.pidePago ? como_pagar : '';
  const saludo = `Hola, ${primerNombre(d.nombre)}. Espero que esté muy bien.`;
  const cierre = c.pidePago ? 'Si ya hizo el pago, no tome en cuenta este mensaje y avíseme para anotarlo. Cualquier duda me dice con confianza. ¡Muchas gracias!' : 'Cualquier duda me dice con confianza. ¡Muchas gracias!';
  const escribir = (n: (t: string) => string) => [saludo, ...(mensaje ? ['', mensaje] : []), '', ...c.dice(n), ...(pagar ? ['', n('Para hacer el pago:'), pagar] : []), '', cierre, u.nombre].join('\n');
  const pie = `${u.nombre} le envía este correo por medio de Quioro, donde lleva sus cuentas personales.\nSi lo responde, le llega directamente.`;
  const html = plantilla({
    titulo: c.titulo, bajada: c.bajada, avance: c.intro, pie,
    contenido: [parrafo(saludo), mensaje && parrafo(mensaje), parrafo(c.intro), c.html, pagar && recuadro('Para hacer el pago', pagar), c.nota && parrafo(c.nota, true), parrafo(cierre), firma(u.nombre, telefono)].filter(Boolean).join(''),
  });
  return { para: d.correo, asunto: c.asunto.replace(/[\r\n]+/g, ' '), texto: `${escribir((t) => t)}\n\n${pie}`, html, de: u.nombre, responder: u.correo, mensaje: escribir((t) => `*${t.replaceAll('*', '')}*`) };
}
const firma = (nombre: string, telefono: string) => parrafo(`${nombre}${telefono ? `\nTeléfono ${telefono}` : ''}`);

function cartaRecordatorio(u: Quien, renglones: Renglon[], hoyIso: string, extra = ''): Carta {
  const uno = renglones.length === 1 ? renglones[0]! : null;
  const cobros = renglones.filter((r) => r.cobro);
  const intro = uno ? `Le escribo para recordarle ${uno.cobro ? 'el pago' : 'lo que tiene pendiente'} del préstamo que tiene conmigo.` : 'Le escribo para recordarle los pagos de los préstamos que tiene conmigo.';
  const monto = (r: Renglon) => formatoDinero(r.valor, r.moneda);
  const total = cobros.length > 1 ? totales(cobros, (r) => r.valor) : '';
  return {
    asunto: `Recordatorio de pago de ${u.nombre}${extra}`, titulo: 'Recordatorio de pago', bajada: `De ${u.nombre}, ${fechaLarga(hoyIso)}`, intro, pidePago: true,
    dice: (n) => [intro, '', ...renglones.flatMap((r, i) => [...(i ? [''] : []), n(r.titulo), `${n(monto(r))}, ${r.frase}`, ...r.detalle]), ...(total ? ['', `Total por pagar: ${n(total)}`] : [])],
    html: `${uno ? destacado({ rot: uno.cobro ? 'Monto por pagar' : 'Le queda por pagar', valor: monto(uno), nota: uno.cobro ? uno.estado.texto : undefined }, uno.estado.tono === 'alerta' ? 'alerta' : 'normal') : total ? destacado({ rot: 'Total por pagar', valor: total }) : ''}${renglones.map((r) => ficha({ titulo: r.titulo, estado: r.estado, monto: uno ? undefined : monto(r), detalle: r.detalle })).join('')}`,
  };
}

const MOVIMIENTOS = 10;
/** Cada préstamo por separado: cómo va y sus movimientos, en orden y con lo que quedó debiendo. */
function fichaEstado(p: PrestamoConEstado): string {
  const { estado: e } = p;
  const m = (v: number) => formatoDinero(v, p.moneda);
  const abonos = p.abonos.toReversed(); // llegan del más reciente al más viejo
  const dia = (f: string) => f.split('-').reverse().join('/');
  const filas = [[dia(p.inicio), 'Préstamo', m(p.monto), m(p.monto)], ...abonos.map((a) => [dia(a.fecha), describirAbono(e, a.id), `−${m(a.monto)}`, m(e.reparto[a.id]!.saldo)])];
  const antes = filas.length - MOVIMIENTOS;
  return ficha({
    titulo: p.concepto, monto: m(e.total), bajoMonto: 'por pagar', pagado: e.abonado / (e.abonado + e.total || 1),
    estado: e.total === 0 ? { texto: 'Pagado', tono: 'normal' } : e.vencido ? { texto: 'Con atraso', tono: 'alerta' } : { texto: e.proxima ? 'Al día' : 'Sin fecha fija', tono: e.proxima ? 'normal' : 'gris' },
    cifras: [{ rot: 'Le presté', valor: m(p.monto) }, { rot: 'Ha abonado', valor: m(e.abonado) }, ...(p.tasa ? [{ rot: 'Intereses a hoy', valor: m(e.interes + e.mora) }] : [])],
    detalle: [...(e.vencido ? [`Para ponerse al día: ${m(e.al_dia)}, pendiente desde el ${fechaLarga(e.atrasado_desde)}.`] : []), ...(e.proxima ? [`Próximo pago: ${m(e.proxima.monto)}, el ${fechaLarga(e.proxima.fecha)}.`] : [])],
    html: cuadro(['Fecha', 'Movimiento', 'Monto', 'Saldo'], filas.slice(-MOVIMIENTOS), 2) + (antes > 0 ? parrafo(`Son los últimos ${MOVIMIENTOS} movimientos. Los demás están en el PDF adjunto.`, true) : ''),
  });
}
function cartaEstado(u: Quien, prestamos: PrestamoConEstado[], hoyIso: string): Carta {
  const intro = `Le comparto cómo ${prestamos.length > 1 ? 'van los préstamos que tiene' : 'va el préstamo que tiene'} conmigo al ${fechaLarga(hoyIso)}.`;
  const total = totales(prestamos, (p) => p.estado.total);
  return {
    asunto: `Estado de cuenta con ${u.nombre}`, titulo: 'Estado de cuenta', bajada: `De ${u.nombre}, ${fechaLarga(hoyIso)}`, intro, pidePago: false, nota: 'Adjunto va el estado de cuenta en PDF, con todos los movimientos de cada préstamo.',
    dice: (n) => [intro, ...prestamos.flatMap((p) => {
      const { estado: e } = p;
      const m = (v: number) => formatoDinero(v, p.moneda);
      return ['', n(p.concepto), `Le presté: ${m(p.monto)}, el ${fechaLarga(p.inicio)}`, `Ha abonado: ${m(e.abonado)}`, `Le queda por pagar: ${n(m(e.total))}`,
        ...(e.vencido ? [`Para ponerse al día: ${m(e.al_dia)}, pendiente desde el ${fechaLarga(e.atrasado_desde)}`] : []), ...(e.proxima ? [`Próximo pago: ${m(e.proxima.monto)}, el ${fechaLarga(e.proxima.fecha)}`] : [])];
    }), ...(prestamos.length > 1 ? ['', `En total le queda por pagar: ${n(total)}`] : [])],
    html: destacado({ rot: 'Le queda por pagar', valor: total, nota: `Ha abonado ${totales(prestamos, (p) => p.estado.abonado)}` }) + subtitulo(prestamos.length > 1 ? 'Detalle de cada préstamo' : 'Detalle del préstamo') + prestamos.map(fichaEstado).join(''),
  };
}

/** Recordatorio o estado de cuenta de los préstamos indicados. Si no hay nada por cobrar pronto, el recordatorio dice cuánto queda. */
export function correoDeudor(u: Quien, d: Deudor, prestamos: PrestamoConEstado[], tipo: 'recordatorio' | 'estado', mensaje = '', hoyIso = hoy()): Promise<CorreoDeudor> {
  return armar(u, d, tipo === 'estado' ? cartaEstado(u, prestamos, hoyIso) : cartaRecordatorio(u, prestamos.map((p) => porCobrar(p, hoyIso, 31) ?? sinFecha(p)), hoyIso), mensaje);
}
export function correoComprobante(u: Quien, d: Deudor, p: PrestamoConEstado, a: Abono): Promise<CorreoDeudor> {
  const m = (v: number) => formatoDinero(v, p.moneda);
  const r = p.estado.reparto[a.id]!;
  const intereses = r.interes + r.mora;
  const intro = `Ya recibí su abono de ${m(a.monto)}. Muchas gracias. Aquí tiene el comprobante.`;
  const datos = [['Fecha', fechaLarga(a.fecha)], ['Préstamo', p.concepto], ...(r.destino === 'libre' ? [] : [['Corresponde a', describirAbono(p.estado, a.id)]]), ...(intereses ? [['A intereses', m(intereses)], ['A la deuda', m(r.capital)]] : []), ['Le queda por pagar', r.saldo ? m(r.saldo) : 'Nada, terminó de pagar'], ['Comprobante', `N.º ${a.id}`]];
  return armar(u, d, {
    asunto: `Recibí su abono de ${m(a.monto)}`, titulo: 'Comprobante de abono', bajada: `De ${u.nombre}, ${fechaLarga(a.fecha)}`, intro, pidePago: false,
    dice: () => [intro, '', ...datos.map(([k, v]) => `${k}: ${v}`)],
    html: destacado({ rot: 'Abono recibido', valor: m(a.monto), nota: r.saldo ? undefined : 'Con este abono terminó de pagar.' }) + cuadro(['', ''], datos as string[][], 1),
  });
}

export async function enviarADeudor(u: Quien, d: Deudor, tipo: TipoCorreo, c: Correo, enviar: Enviar = enviarCorreo): Promise<void> {
  await enviar(c);
  await insertar(db, 'deudor_correos', u.id, { deudor_id: d.id, creado: new Date().toISOString(), tipo, asunto: c.asunto, para: c.para });
}

/** Avisos que tocan hoy para un préstamo: antes del pago, el día que vence y mientras siga atrasado. */
function etapas(p: PrestamoConEstado, hoyIso: string): string[] {
  const { proxima, vencido, atrasado_desde, dias_atraso } = p.estado;
  const lista: string[] = [];
  const faltan = proxima ? diasEntre(hoyIso, proxima.fecha) : Infinity;
  if (proxima && faltan <= p.dias_aviso) lista.push(`prestamo:${p.id}:${proxima.fecha}:${faltan <= 0 ? 'vence' : 'antes'}`);
  if (vencido) {
    const vuelta = p.insistir ? Math.floor(dias_atraso / p.insistir) : 0;
    if (vuelta) lista.push(`prestamo:${p.id}:${atrasado_desde}:atraso${vuelta}`);
    else if (dias_atraso <= 7) lista.push(`prestamo:${p.id}:${atrasado_desde}:vence`);
  }
  return lista;
}

/** Revisa los préstamos con recordatorio y manda a cada quien un solo correo con lo suyo. */
export async function revisarCobros(enviar: Enviar = enviarCorreo, ahora = new Date()): Promise<number> {
  if (horaLocal(ahora) < HORA) return 0;
  const hoyIso = hoy(ahora);
  let enviados = 0;
  const usuarios = await db.todos<Quien>("SELECT id, correo, nombre FROM usuarios u WHERE estado = 'activo' AND EXISTS (SELECT 1 FROM prestamos p WHERE p.user_id = u.id AND p.recordar = 1 AND p.activo = 1)");
  for (const u of usuarios) {
    const deudores = await db.todos<Deudor>("SELECT * FROM deudores WHERE user_id = ? AND activo = 1 AND correo <> ''", [u.id]);
    const prestamos = (await prestamosDe(u.id, hoyIso)).filter((p) => p.recordar && p.activo && p.estado.total > 0);
    const ya = new Set((await db.todos<{ clave: string }>("SELECT clave FROM recordatorios WHERE user_id = ? AND clave LIKE 'prestamo:%'", [u.id])).map((x) => x.clave));
    for (const d of deudores) {
      const toca = prestamos.filter((p) => p.deudor_id === d.id).map((p) => ({ p, claves: etapas(p, hoyIso) })).filter((x) => x.claves.some((k) => !ya.has(k)));
      if (!toca.length) continue;
      try {
        const renglones = toca.map(({ p }) => porCobrar(p, hoyIso, p.dias_aviso)!);
        const uno = toca.length === 1 && !toca[0]!.p.estado.vencido ? `: ${renglones[0]!.frase}` : '';
        await enviarADeudor(u, d, 'recordatorio', await armar(u, d, cartaRecordatorio(u, renglones, hoyIso, uno)), enviar);
        enviados += 1;
        for (const k of toca.flatMap((x) => x.claves)) await db.correr('INSERT INTO recordatorios (user_id, clave, enviado) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [u.id, k, hoyIso]);
      } catch (e) {
        // Sin correo, nombre ni montos en el registro. Se vuelve a intentar en la próxima revisión.
        console.error(JSON.stringify({ nivel: 'error', tarea: 'cobros', usuario: u.id, error: (e as { code?: string }).code ?? (e as Error).name }));
      }
    }
    await db.correr("DELETE FROM recordatorios WHERE user_id = ? AND clave LIKE 'prestamo:%' AND enviado < ?", [u.id, sumarDias(hoyIso, -120)]);
  }
  return enviados;
}
