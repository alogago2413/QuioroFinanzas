import type { Content, TableCell } from 'pdfmake/interfaces';
import { MONEDAS, formatoDinero } from '../../shared/dinero.ts';
import { fechaLarga, hoy } from '../../shared/fechas.ts';
import { montoEnLetras, numeroEnLetras } from '../../shared/letras.ts';
import { TOPE_LEGAL, avisoTope, describirForma } from '../../shared/prestamos.ts';
import type { Abono, Deudor, Prestamista, Prestamo } from './pages/prestado/datos.tsx';
import { FONDO, LINEAS, PRIMARIO, ROJO, SUAVE, crear, encabezados, subtitulo } from './pdf.ts';

/** La letra del documento no trae el símbolo del colón: los montos en colones van sin símbolo o con la palabra. */
const plata = (v: number, p: Prestamo) => formatoDinero(v, p.moneda).replace('₡', '').replaceAll('\u202f', '\u00a0');
const celda = (v: number, p: Prestamo, extra: object = {}): TableCell => ({ text: plata(v, p), alignment: 'right', noWrap: true, ...extra });
const nota = (ps: Prestamo[]) => (ps.some((p) => p.moneda === 'CRC') ? 'Montos en colones, salvo que se indique otra moneda.' : '');
const pct = (n: number) => `${n.toLocaleString('es-CR', { maximumFractionDigits: 2 })} %`;
const datos = (filas: [string, string][]): Content => ({ table: { widths: [130, '*'], body: filas.map(([k, v]): TableCell[] => [{ text: k, color: SUAVE }, { text: v, bold: true }]) }, layout: LINEAS, margin: [0, 0, 0, 14] });
const ESTADO = { pagada: 'Pagado', atrasada: 'Atrasado', parcial: 'Una parte', pendiente: 'Pendiente' } as const;

export function pdfEstadoCuenta(ps: Prestamo[], d: Deudor, yo: string): Promise<Blob> {
  return crear('Estado de cuenta', `${d.nombre}. Al ${fechaLarga(hoy())}. ${nota(ps)}`, [
    { text: `Dinero prestado por ${yo}.`, margin: [0, 0, 0, 12] },
    ...ps.flatMap((p): Content[] => {
      const { estado: e } = p;
      const abonos = [...p.abonos].reverse();
      const conInteres = p.tasa > 0;
      return [subtitulo(p.concepto), datos([
        ['Prestado', `${plata(p.monto, p)}, el ${fechaLarga(p.inicio)}`], ['Ha abonado', plata(e.abonado, p)], ['Forma de pago', describirForma(p)],
        ...(conInteres ? [['Interés', `${pct(p.tasa)} anual${p.tasa_mora ? `, y ${pct(p.tasa_mora)} por atraso` : ''}`], ['Intereses a hoy', plata(e.interes + e.mora, p)]] as [string, string][] : []),
        ...(e.vencido ? [['Atrasado', `${plata(e.al_dia, p)}, desde el ${fechaLarga(e.atrasado_desde)}`]] as [string, string][] : []), ...(e.proxima ? [['Próximo pago', `${plata(e.proxima.monto, p)}, el ${fechaLarga(e.proxima.fecha)}`]] as [string, string][] : []), ['Total por pagar', plata(e.total, p)]]),
      ...(abonos.length ? [{ table: { headerRows: 1, dontBreakRows: true, widths: conInteres ? ['*', 80, 80, 80, 80] : ['*', 100, 100], body: [encabezados(['Abonos'], conInteres ? ['Monto', 'A intereses', 'A la deuda', 'Quedó en'] : ['Monto', 'Quedó en']),
        ...abonos.map((a): TableCell[] => { const r = e.reparto[a.id]!; return [{ text: fechaLarga(a.fecha) }, celda(a.monto, p), ...(conInteres ? [celda(r.interes + r.mora, p), celda(r.capital, p)] : []), celda(r.saldo, p)]; })] }, layout: LINEAS, margin: [0, 0, 0, 14] } as Content] : [{ text: 'Sin abonos.', color: SUAVE, margin: [0, 0, 0, 14] } as Content]),
      ...(e.cuotas.length > 1 && e.total ? [{ table: { headerRows: 1, dontBreakRows: true, widths: conInteres ? ['*', 90, 90, 70] : ['*', 110, 80], body: [encabezados(['Pagos previstos'], [...(conInteres ? ['Interés'] : []), 'Pago', 'Estado']),
        ...e.cuotas.map((x): TableCell[] => [{ text: fechaLarga(x.fecha) }, ...(conInteres ? [celda(x.interes, p)] : []), celda(x.pago, p), { text: ESTADO[x.estado], alignment: 'right', color: x.estado === 'atrasada' ? ROJO : SUAVE }])] }, layout: LINEAS, margin: [0, 0, 0, 18] } as Content] : [])];
    }),
  ]);
}

export function pdfComprobante(p: Prestamo, a: Abono, d: Deudor, yo: string): Promise<Blob> {
  const r = p.estado.reparto[a.id]!;
  return crear(`Comprobante de abono n.º ${a.id}`, `${fechaLarga(a.fecha)}. ${nota([p])}`, [
    { table: { widths: ['*'], body: [[{ stack: [{ text: 'Monto recibido', color: SUAVE }, { text: plata(a.monto, p), bold: true, fontSize: 22, color: PRIMARIO }, { text: montoEnLetras(a.monto, p.moneda), color: SUAVE }], fillColor: FONDO, margin: [12, 10, 12, 10] }]] }, layout: 'noBorders', margin: [0, 0, 0, 14] },
    datos([['Recibido de', `${d.nombre}${d.cedula ? `, cédula ${d.cedula}` : ''}`], ['Recibido por', yo], ['Préstamo', `${p.concepto}, por ${plata(p.monto, p)}`], ['Forma de pago', a.medio || 'Sin indicar'],
      ...(p.tasa ? [['A intereses', plata(r.interes + r.mora, p)], ['A la deuda', plata(r.capital, p)]] as [string, string][] : []), ['Quedó debiendo', plata(r.saldo, p)], ...(a.nota ? [['Nota', a.nota]] as [string, string][] : [])]),
    firmas([[yo, 'Recibe']]),
  ]);
}

/* Documentos para firmar, con el texto que ya usaba el Control Mensual. */
const firmas = (quienes: [string, string][]): Content => ({ columns: quienes.map(([nombre, rol]) => ({ width: 230, stack: [{ canvas: [{ type: 'line', x1: 0, y1: 0, x2: 210, y2: 0, lineWidth: 0.8 }] }, { text: nombre, bold: true, margin: [0, 5, 0, 0] }, { text: rol, color: SUAVE }] })), columnGap: 30, margin: [0, 56, 0, 0], unbreakable: true } as Content);
const calidades = (nombre: string, x: { cedula: string; estado_civil: string; ocupacion: string; direccion: string }) =>
  [nombre.toUpperCase(), 'mayor de edad', x.estado_civil.toLowerCase(), x.ocupacion.toLowerCase(), x.direccion && `con domicilio en ${x.direccion}`, `cédula número ${x.cedula}`].filter(Boolean).join(', ');
const enLetras = (v: number, p: Prestamo) => `${montoEnLetras(v, p.moneda).toUpperCase()} (${plata(v, p)}${p.moneda === 'CRC' ? ' colones' : ''})`;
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
  return crear(`Pagaré n.º ${p.id}`, `Por ${plata(base(p), p)} ${p.moneda === 'CRC' ? 'colones' : ''}. ${lugar}, ${fecha}.`, [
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
  return crear(`Contrato de préstamo personal n.º ${p.id}`, `Por ${plata(monto, p)} ${p.moneda === 'CRC' ? 'colones' : ''}. ${lugar}, ${fechaLarga(p.plan_desde)}.`, [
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
