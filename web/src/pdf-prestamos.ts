import type { Content, TableCell } from 'pdfmake/interfaces';
import { MONEDAS, formatoDinero } from '../../shared/dinero.ts';
import { fechaLarga, hoy } from '../../shared/fechas.ts';
import { montoEnLetras, numeroEnLetras } from '../../shared/letras.ts';
import { TOPE_LEGAL, avisoTope, describirAbono, describirForma } from '../../shared/prestamos.ts';
import type { Abono, Deudor, Prestamista, Prestamo } from './pages/prestado/datos.tsx';
import { CUADRO, FONDO, LINEAS, PRIMARIO, ROJO, SUAVE, cabecera, crear, encabezados, subtitulo } from './pdf.ts';

/** La letra del documento no trae el símbolo del colón: los montos en colones llevan CRC. */
const plata = (v: number, p: Prestamo) => formatoDinero(v, p.moneda).replace('₡', 'CRC\u00a0');
const celda = (v: number, p: Prestamo, extra: object = {}): TableCell => ({ text: plata(v, p), alignment: 'right', noWrap: true, ...extra });
const numerica = (f: string) => f.split('-').reverse().join('/');
const pct = (n: number) => `${n.toLocaleString('es-CR', { maximumFractionDigits: 2 })} %`;
const datos = (filas: [string, string][]): Content => ({ table: { widths: [130, '*'], body: filas.map(([k, v]): TableCell[] => [{ text: k, color: SUAVE }, { text: v, bold: true }]) }, layout: LINEAS, margin: [0, 0, 0, 14] });
const ESTADO = { pagada: 'Pagado', atrasada: 'Atrasado', parcial: 'Una parte', pendiente: 'Pendiente' } as const;

const situacion = ({ estado: e }: Prestamo): TableCell => (e.total === 0 ? { text: 'Pagado', color: PRIMARIO } : e.vencido ? { text: 'Atrasado', color: ROJO, bold: true } : { text: e.proxima ? 'Al día' : 'Sin fecha fija' });

/** Mismo orden que el Control Mensual: persona, resumen, detalle de cuentas e historial de abonos. */
export function pdfEstadoCuenta(ps: Prestamo[], d: Deudor, yo: string): Promise<Blob> {
  const monedas = [...new Set(ps.map((p) => p.moneda))];
  const abonos = ps.flatMap((p) => p.abonos.map((a) => ({ a, p }))).sort((x, y) => y.a.fecha.localeCompare(x.a.fecha) || y.a.id - x.a.id);
  const conInteres = ps.some((p) => p.tasa > 0);
  const dato = (text: string): TableCell => ({ text, bold: true });
  const cuadro = (widths: (string | number)[], body: TableCell[][], abajo = 14): Content => ({ table: { headerRows: 1, dontBreakRows: true, widths, body }, layout: CUADRO, margin: [0, 0, 0, abajo] });
  return crear('Estado de cuenta', `Al ${fechaLarga(hoy())}`, [
    { table: { widths: [62, '*', 62, 120], body: [
      [{ text: 'Persona', color: SUAVE }, dato(d.nombre), { text: 'Cédula', color: SUAVE }, dato(d.cedula || 'Sin indicar')],
      [{ text: 'Le debe a', color: SUAVE }, dato(yo), { text: 'Teléfono', color: SUAVE }, dato(d.telefono || 'Sin indicar')]] }, layout: { ...CUADRO, fillColor: () => FONDO }, margin: [0, 0, 0, 12] },
    cuadro([70, '*', '*', '*'], [cabecera(['Préstamos'], ['Monto original', 'Total abonado', 'Saldo pendiente']), ...monedas.map((m): TableCell[] => {
      const suyos = ps.filter((p) => p.moneda === m);
      const suma = (f: (p: Prestamo) => number, extra = {}) => celda(suyos.reduce((t, p) => t + f(p), 0), suyos[0]!, { bold: true, fontSize: 11.5, ...extra });
      return [{ text: String(suyos.length), bold: true, fontSize: 11.5 }, suma((p) => p.monto), suma((p) => p.estado.abonado), suma((p) => p.estado.total, { color: PRIMARIO })];
    })]),
    subtitulo('Detalle de cuentas'),
    cuadro(['*', 62, 88, 88, 88], [cabecera(['Referencia', 'Estado'], ['Original', 'Abonado', 'Saldo']), ...ps.map((p): TableCell[] => {
      const { estado: e } = p;
      const lineas = [`Prestado el ${numerica(p.inicio)}. ${describirForma(p)}.`,
        ...(p.tasa ? [`Interés del ${pct(p.tasa)} anual${p.tasa_mora ? `, y ${pct(p.tasa_mora)} por atraso` : ''}. Intereses a hoy: ${plata(e.interes + e.mora, p)}.`] : []),
        ...(e.proxima ? [`Próximo pago: ${plata(e.proxima.monto, p)}, el ${numerica(e.proxima.fecha)}.`] : [])];
      return [{ stack: [{ text: p.concepto, bold: true }, ...lineas.map((text) => ({ text, color: SUAVE, fontSize: 8 })), ...(e.vencido ? [{ text: `Atrasado: ${plata(e.al_dia, p)}, desde el ${numerica(e.atrasado_desde)}.`, color: ROJO, fontSize: 8 }] : [])] },
        situacion(p), celda(p.monto, p), celda(e.abonado, p), celda(e.total, p, { bold: true })];
    })]),
    subtitulo('Historial de abonos'),
    abonos.length ? cuadro([54, '*', 70, 28, ...(conInteres ? [78] : []), 82, 82], [cabecera(['Fecha', 'Referencia', 'Método', 'N.º'], [...(conInteres ? ['A intereses'] : []), 'Monto', 'Quedó en']),
      ...abonos.map(({ a, p }): TableCell[] => { const r = p.estado.reparto[a.id]!; return [{ text: numerica(a.fecha) }, { stack: [{ text: p.concepto }, ...(r.destino === 'libre' ? [] : [{ text: describirAbono(p.estado, a.id), color: SUAVE, fontSize: 8 }])] }, { text: a.medio || 'Sin indicar' }, { text: String(a.id) }, ...(conInteres ? [celda(r.interes + r.mora, p)] : []), celda(a.monto, p, { bold: true }), celda(r.saldo, p)]; })]) : { text: 'Sin abonos.', color: SUAVE, margin: [0, 0, 0, 14] },
    ...ps.filter((p) => p.estado.cuotas.length > 1 && p.estado.total).flatMap((p): Content[] => [subtitulo(ps.length > 1 ? `Plan de pagos: ${p.concepto}` : 'Plan de pagos'),
      cuadro([40, '*', ...(p.tasa ? [84] : []), 88, 88, 88, 62], [cabecera(['Cuota', 'Fecha'], [...(p.tasa ? ['Interés'] : []), 'Monto', 'Pagado', 'Falta', 'Estado']),
        ...p.estado.cuotas.map((x): TableCell[] => [{ text: String(x.numero) }, { text: numerica(x.fecha) }, ...(p.tasa ? [celda(x.interes, p)] : []), celda(x.pago, p), celda(x.pagado, p), celda(x.falta, p), { text: ESTADO[x.estado], alignment: 'right', color: x.estado === 'atrasada' ? ROJO : SUAVE }])])]),
  ]);
}

/** Recibo pequeño, con los recuadros y el monto resaltado del Control Mensual. */
export function pdfComprobante(p: Prestamo, a: Abono, d: Deudor, yo: string): Promise<Blob> {
  const r = p.estado.reparto[a.id]!;
  const filas = (pares: [string, string][]): Content => ({ table: { widths: [74, '*'], body: pares.map(([k, v]): TableCell[] => [{ text: k, color: SUAVE, fontSize: 8 }, { text: v, bold: true }]) }, layout: { ...CUADRO, vLineWidth: (i: number) => (i === 1 ? 0 : 0.5), fillColor: () => null, paddingTop: () => 3.2, paddingBottom: () => 3.2 } });
  return crear('Caudal', 'Comprobante de abono recibido', [
    filas([['Comprobante', `N.º ${a.id}`], ['Fecha', numerica(a.fecha)], ['Método', a.medio || 'Sin indicar'], ['Persona', d.nombre], ...(d.cedula ? [['Cédula', d.cedula]] as [string, string][] : []), ['Recibido por', yo], ['Referencia', p.concepto], ...(r.destino === 'libre' ? [] : [['Corresponde a', describirAbono(p.estado, a.id)]] as [string, string][])]),
    { table: { widths: ['*'], body: [[{ stack: [{ text: 'Monto recibido', color: SUAVE, fontSize: 8 }, { text: plata(a.monto, p), bold: true, fontSize: 16, color: PRIMARIO, alignment: 'right' }, { text: montoEnLetras(a.monto, p.moneda), color: SUAVE, fontSize: 7.5, alignment: 'right' }], fillColor: '#e6f4f1' }]] }, layout: { ...CUADRO, fillColor: () => null }, margin: [0, 6, 0, 6] },
    filas([...(p.tasa ? [['A intereses', plata(r.interes + r.mora, p)], ['A la deuda', plata(r.capital, p)]] as [string, string][] : []), ['Saldo pendiente', plata(r.saldo, p)], ...(a.nota ? [['Nota', a.nota]] as [string, string][] : [])]),
    { text: 'Documento generado desde Caudal', color: SUAVE, fontSize: 7, alignment: 'center', margin: [0, 7, 0, 0] },
  ], true);
}

/* Documentos para firmar, con el texto que ya usaba el Control Mensual. */
const firmas = (quienes: [string, string][]): Content => ({ columns: quienes.map(([nombre, rol]) => ({ width: 230, stack: [{ canvas: [{ type: 'line', x1: 0, y1: 0, x2: 210, y2: 0, lineWidth: 0.8 }] }, { text: nombre, bold: true, margin: [0, 5, 0, 0] }, { text: rol, color: SUAVE }] })), columnGap: 30, margin: [0, 56, 0, 0], unbreakable: true } as Content);
const calidades = (nombre: string, x: { cedula: string; estado_civil: string; ocupacion: string; direccion: string }) =>
  [nombre.toUpperCase(), 'mayor de edad', x.estado_civil.toLowerCase(), x.ocupacion.toLowerCase(), x.direccion && `con domicilio en ${x.direccion}`, `cédula número ${x.cedula}`].filter(Boolean).join(', ');
const enLetras = (v: number, p: Prestamo) => `${montoEnLetras(v, p.moneda).toUpperCase()} (${plata(v, p)})`;
function pagos(p: Prestamo): string {
  const c = p.estado.cuotas;
  // Un plan que empezó después del préstamo reparte solo lo que faltaba: el documento vale por el saldo de ese día.
  if (!c.length) return 'a la vista, cuando EL ACREEDOR lo solicite por escrito';
  if (c.length === 1) return `en un solo pago de ${plata(c[0]!.pago, p)}, el ${fechaLarga(c[0]!.fecha)}`;
  const [tipo, ultima] = [c[1]!, c.at(-1)!];
  return `mediante ${c.length} (${numeroEnLetras(c.length)}) pagos de ${plata(tipo.pago, p)}${c[0]!.pago !== tipo.pago ? `, salvo el primero, de ${plata(c[0]!.pago, p)}` : ''}${ultima.pago !== tipo.pago ? `, ${c[0]!.pago !== tipo.pago ? 'y' : 'salvo'} el último, de ${plata(ultima.pago, p)}` : ''}. Paga ${describirForma(p).toLowerCase()}, desde el ${fechaLarga(c[0]!.fecha)} hasta el ${fechaLarga(ultima.fecha)}`;
}
function intereses(p: Prestamo): string {
  if (!p.tasa) return 'La suma adeudada no devengará intereses.';
  const dentro = !avisoTope(p.moneda, Infinity, Math.max(p.tasa, p.tasa_mora), hoy()) && ['CRC', 'USD'].includes(p.moneda) && p.inicio >= '2026-07-01' && p.inicio <= TOPE_LEGAL.hasta;
  return `La suma adeudada devengará un interés corriente del ${pct(p.tasa)} anual sobre saldos.${p.tasa_mora ? ` En caso de atraso, el capital vencido devengará en su lugar un interés moratorio del ${pct(p.tasa_mora)} anual hasta su efectivo pago.` : ''}${dentro ? ` Las tasas pactadas no superan la tasa anual máxima fijada por el Banco Central de Costa Rica para el ${TOPE_LEGAL.periodo}, conforme a la Ley N.º 9859.` : ''}`;
}
/** Lo que se debía cuando empezó a regir la forma de pago vigente. */
const base = (p: Prestamo) => (p.plan_desde > p.inicio && p.estado.cuotas.length ? p.estado.cuotas.reduce((t, x) => t + x.capital, 0) : p.monto);
const parrafo = (text: string): Content => ({ text, alignment: 'justify', lineHeight: 1.25, margin: [0, 0, 0, 9] });

export function pdfPagare(p: Prestamo, d: Deudor, yo: Prestamista, nombre: string): Promise<Blob> {
  const contacto = [d.telefono && `teléfono ${d.telefono}`, d.correo && `correo ${d.correo}`].filter(Boolean).join(' y ');
  const lugar = yo.lugar || 'San José';
  const fecha = fechaLarga(p.plan_desde);
  return crear(`Pagaré n.º ${p.id}`, `Por ${plata(base(p), p)}. ${lugar}, ${fecha}.`, [
    parrafo(`Yo, ${calidades(d.nombre, d)}, en adelante EL DEUDOR, por medio de este PAGARÉ me obligo de forma incondicional a pagar a la orden de ${calidades(nombre, yo)}, en adelante EL ACREEDOR, la suma de ${enLetras(base(p), p)}, en ${lugar} o mediante transferencia a la cuenta que EL ACREEDOR indique.`),
    parrafo(`Esta suma se pagará ${pagos(p)}.`), parrafo(intereses(p)),
    parrafo('La falta de pago en la fecha convenida facultará al tenedor de este pagaré para dar por vencida anticipadamente la totalidad de la obligación y exigir de inmediato el pago del saldo y los gastos de cobro judicial y extrajudicial.'),
    parrafo(`Renuncio a mi domicilio y a los requerimientos de pago; la mora se producirá por el simple retraso.${contacto ? ` Para notificaciones señalo: ${contacto}.` : ''}`),
    parrafo(`Este pagaré garantiza el contrato de préstamo personal n.º ${p.id} entre las mismas partes. Firmo en ${lugar}, el ${fecha}.`), firmas([[d.nombre, `Deudor. Cédula ${d.cedula}`]]),
  ]);
}

export function pdfContrato(p: Prestamo, d: Deudor, yo: Prestamista, nombre: string): Promise<Blob> {
  const lugar = yo.lugar || 'San José';
  const c = p.estado.cuotas;
  const monto = base(p);
  const medios = (t: string, x: string) => [t && `teléfono ${t}`, x && `correo ${x}`].filter(Boolean).join(' y ') || 'los medios que oportunamente comunique';
  const clausula = (titulo: string, text: string): Content => ({ text: [{ text: `${titulo}. `, bold: true }, text], alignment: 'justify', lineHeight: 1.2, margin: [0, 0, 0, 8] });
  return crear(`Contrato de préstamo personal n.º ${p.id}`, `Por ${plata(monto, p)}. ${lugar}, ${fechaLarga(p.plan_desde)}.`, [
    datos([['Monto', plata(monto, p)], ['Moneda', MONEDAS[p.moneda][0]], ['Interés', p.tasa ? `${pct(p.tasa)} anual${p.tasa_mora ? `. Por atraso: ${pct(p.tasa_mora)}` : ''}` : 'Sin intereses'], ['Forma de pago', describirForma(p)], ...(c.length ? [['Total por pagar', plata(c.reduce((t, x) => t + x.pago, 0), p)]] as [string, string][] : [])]),
    parrafo(`Entre nosotros, ${calidades(nombre, yo)}, en adelante EL ACREEDOR, y ${calidades(d.nombre, d)}, en adelante EL DEUDOR, convenimos en celebrar este contrato de préstamo personal, que se regirá por las siguientes cláusulas:`),
    clausula('PRIMERA, monto y destino', `EL ACREEDOR otorga a EL DEUDOR un préstamo por la suma de ${enLetras(monto, p)}, para: ${p.concepto}.`),
    clausula('SEGUNDA, entrega', p.plan_desde > p.inicio ? `El dinero se entregó el ${fechaLarga(p.inicio)} por ${plata(p.monto, p)}. El monto de este contrato es lo que se debía al ${fechaLarga(p.plan_desde)}.` : `El dinero se entrega de una sola vez el ${fechaLarga(p.inicio)}, en efectivo o por transferencia. El comprobante de la transferencia o el recibo firmado por EL DEUDOR son prueba suficiente de la entrega.`),
    clausula('TERCERA, intereses', `${intereses(p)}${p.tasa ? ' Los intereses se calculan únicamente sobre el capital y no se capitalizan.' : ''} Este préstamo no tiene comisiones ni cargos adicionales a los aquí indicados.`),
    clausula('CUARTA, plazo y forma de pago', `EL DEUDOR pagará ${pagos(p)}.${c.length > 1 ? ' Las fechas y montos constan en el anexo, que forma parte de este contrato.' : ''}`),
    clausula('QUINTA, aplicación de los pagos y pago anticipado', `${p.tasa ? 'Todo pago se aplicará primero a los intereses por atraso, luego a los intereses corrientes y el resto al capital. ' : 'Todo pago rebaja el capital. '}EL DEUDOR podrá hacer abonos extraordinarios o cancelar anticipadamente sin penalidad alguna.`),
    clausula('SEXTA, lugar y comprobantes', `Los pagos se harán en ${lugar} o por transferencia a la cuenta que EL ACREEDOR indique. EL ACREEDOR entregará un comprobante por cada pago recibido.`),
    clausula('SÉTIMA, vencimiento anticipado', 'EL ACREEDOR podrá dar por vencido el plazo y exigir de inmediato el saldo y los gastos de cobro, sin requerimiento previo, si EL DEUDOR: a) se atrasa en cualquiera de los pagos pactados; b) incumple otra obligación de este contrato; c) sufre embargo u otra medida cautelar que afecte su capacidad de pago; o d) suministró información falsa.'),
    clausula('OCTAVA, garantía', 'En respaldo de esta obligación, EL DEUDOR suscribe a favor de EL ACREEDOR un pagaré por el monto de este contrato, que le será devuelto o anulado al cancelar la totalidad de la deuda.'),
    clausula('NOVENA, gastos y renuncias', 'Los gastos de cobro judicial y extrajudicial que cause el incumplimiento de EL DEUDOR correrán por su cuenta. EL DEUDOR renuncia a su domicilio y a los requerimientos de pago; la mora se producirá por el simple retraso.'),
    clausula('DÉCIMA, declaraciones', 'EL DEUDOR declara que recibió copia de este contrato y del pagaré, que fue informado del monto, los intereses y la forma de pago, que la información que brindó es verdadera y que leyó y entendió este contrato.'),
    clausula('UNDÉCIMA, notificaciones', `Las comunicaciones serán válidas si se hacen por escrito a estos medios: EL ACREEDOR, ${medios(yo.telefono, '')}; EL DEUDOR, ${medios(d.telefono, d.correo)}. Todo cambio debe comunicarse por escrito dentro de los diez días hábiles siguientes.`),
    clausula('DUODÉCIMA, divisibilidad y ley aplicable', 'Si alguna cláusula se declarara nula, las demás conservan su validez. Este contrato se rige por las leyes de la República de Costa Rica.'),
    parrafo(`Leído lo anterior, ambas partes lo aceptamos y firmamos en dos tantos de un mismo tenor, en ${lugar}, el ${fechaLarga(p.plan_desde)}.`),
    firmas([[nombre, `Acreedor. Cédula ${yo.cedula}`], [d.nombre, `Deudor. Cédula ${d.cedula}`]]),
    ...(c.length > 1 ? [{ ...(subtitulo('Anexo: pagos previstos') as object), pageBreak: 'before' } as Content, { table: { headerRows: 1, dontBreakRows: true, widths: p.tasa ? [30, '*', 80, 80, 80, 80] : [30, '*', 110, 110], body: [encabezados(['N.º', 'Fecha'], p.tasa ? ['Pago', 'Interés', 'Capital', 'Saldo'] : ['Pago', 'Saldo']),
      ...c.map((x): TableCell[] => [{ text: String(x.numero) }, { text: fechaLarga(x.fecha) }, celda(x.pago, p), ...(p.tasa ? [celda(x.interes, p), celda(x.capital, p)] : []), celda(x.saldo, p)])] }, layout: LINEAS } as Content] : []),
  ]);
}
