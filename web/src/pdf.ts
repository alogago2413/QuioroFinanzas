import normal from './fuentes/hanken-grotesk-400.ttf?url';
import negrita from './fuentes/hanken-grotesk-700.ttf?url';
import pdfMake from 'pdfmake/build/pdfmake.js';
import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { formatoDinero } from '../../shared/dinero.ts';
import { fechaLarga, nombreMes } from '../../shared/fechas.ts';
import { pendienteDe, type Partida } from '../../shared/presupuesto.ts';
import { totalDe, type Articulo, type Lista } from './lista.ts';
import type { DatosMes } from './pages/plan.tsx';

const TINTA = '#12262d', LINEA = '#d9e2e4';
export const SUAVE = '#5b6f77', PRIMARIO = '#0b7a75', FONDO = '#eef4f4', ROJO = '#b3341f';
/** La letra del documento no trae el símbolo del colón: la moneda se aclara una vez, arriba. */
const plata = (v: number) => formatoDinero(v).replace('₡', '');
const num = (v: number, extra: object = {}): TableCell => ({ text: plata(v), alignment: 'right', noWrap: true, ...extra });
export const subtitulo = (text: string): Content => ({ text, bold: true, fontSize: 12, margin: [0, 0, 0, 6] });
export const encabezados = (izquierda: string[], derecha: string[]): TableCell[] => [...izquierda.map((text) => ({ text })), ...derecha.map((text) => ({ text, alignment: 'right' as const }))].map((c) => ({ ...c, color: SUAVE, fontSize: 8.5 }));
export const OSCURO = '#24414a';
/** Tabla con encabezado oscuro, cuadrícula y filas alternas. */
export const CUADRO = { hLineWidth: () => 0.5, vLineWidth: () => 0.5, hLineColor: () => LINEA, vLineColor: () => LINEA, paddingTop: () => 4.5, paddingBottom: () => 4.5, paddingLeft: () => 6, paddingRight: () => 6, fillColor: (fila: number) => (fila === 0 ? OSCURO : fila % 2 ? null : '#f5f9f9') };
export const cabecera = (izquierda: string[], derecha: string[]): TableCell[] => [...izquierda.map((text) => ({ text })), ...derecha.map((text) => ({ text, alignment: 'right' as const }))].map((c) => ({ ...c, color: '#ffffff', bold: true, fontSize: 8.5 }));
export const LINEAS = { hLineWidth: () => 0.6, vLineWidth: () => 0, hLineColor: () => LINEA, paddingTop: () => 3.4, paddingBottom: () => 3.4 };
const fechaDeHoy = () => new Date().toLocaleDateString('es-CR', { dateStyle: 'long' });

/** Hoja carta con el estilo de Caudal o, con `recibo`, una hoja pequeña que mide lo que ocupa el contenido. */
export function crear(titulo: string, bajada: string, content: Content[], recibo = false): Promise<Blob> {
  const url = (x: string) => new URL(x, window.location.origin).href;
  pdfMake.addFonts({ Hanken: { normal: url(normal), bold: url(negrita), italics: url(normal), bolditalics: url(negrita) } });
  const doc: TDocumentDefinitions = {
    ...(recibo ? { pageSize: { width: 260, height: 'auto' }, pageMargins: [14, 14, 14, 14] } : { pageSize: 'LETTER', pageMargins: [40, 42, 40, 44] }),
    info: { title: titulo }, defaultStyle: { font: 'Hanken', fontSize: recibo ? 8.7 : 9.5, color: TINTA },
    footer: recibo ? undefined : (pagina, total) => ({ columns: [{ text: 'Caudal' }, { text: `Página ${pagina} de ${total}`, alignment: 'right' }], margin: [40, 14, 40, 0], fontSize: 8, color: SUAVE }),
    content: recibo
      ? [{ table: { widths: ['*'], body: [[{ stack: [{ text: titulo.toUpperCase(), bold: true, fontSize: 12 }, { text: bajada, fontSize: 8.5, color: '#dfeeee' }], alignment: 'center', color: '#ffffff', fillColor: OSCURO, margin: [0, 5, 0, 5] }]] }, layout: 'noBorders', margin: [0, 0, 0, 7] }, ...content]
      : [{ text: titulo, bold: true, fontSize: 20 }, { text: bajada, color: SUAVE, margin: [0, 3, 0, 14] }, ...content],
  };
  return pdfMake.createPdf(doc).getBlob();
}

/** Lista de compras con casillas: sirve impresa para llevarla a la tienda o como comprobante de lo comprado. */
export function pdfLista(l: Lista, articulos: Articulo[], lugar: string): Promise<Blob> {
  const casilla = (lleno: boolean): TableCell => ({ canvas: [{ type: 'rect', x: 0, y: 1.5, w: 9, h: 9, r: 2, lineWidth: 0.8, lineColor: lleno ? PRIMARIO : SUAVE, ...(lleno ? { color: PRIMARIO } : {}) }] });
  // Antes de comprar solo importa qué llevar y cuánto; los precios salen cuando ya hay algo comprado.
  if (!l.cerrada && !articulos.some((a) => a.en_canasto)) {
    return crear(l.nombre, `${lugar}. Al ${fechaDeHoy()}.`, [{ table: { headerRows: 1, dontBreakRows: true, widths: [12, '*', 70], body: [encabezados(['', 'Artículo'], ['Cantidad']),
      ...articulos.map((a): TableCell[] => [casilla(false), { text: a.nombre }, { text: a.cantidad.toLocaleString('es-CR'), alignment: 'right' }])] }, layout: LINEAS }]);
  }
  const filas = (titulo: string, lista: Articulo[]): TableCell[][] => (lista.length === 0 ? [] : [
    [{ text: titulo, bold: true, color: PRIMARIO, colSpan: 4 }, { text: '' }, { text: '' }, { text: '' }, lista[0]!.en_canasto ? num(lista.reduce((t, a) => t + totalDe(a), 0), { bold: true }) : { text: '' }].map((c) => ({ ...(c as object), fillColor: FONDO })) as TableCell[],
    ...lista.map((a): TableCell[] => [casilla(Boolean(a.en_canasto)), { text: a.nombre }, { text: a.cantidad.toLocaleString('es-CR'), alignment: 'right' }, a.en_canasto && a.precio ? num(a.precio) : { text: '' }, a.en_canasto && totalDe(a) ? num(totalDe(a)) : { text: '' }])]);
  const comprados = articulos.filter((a) => a.en_canasto);
  const total = comprados.reduce((t, a) => t + totalDe(a), 0);
  return crear(l.nombre, `${lugar}. ${l.cerrada ? `Comprada el ${fechaLarga(l.cerrada)}` : `Al ${fechaDeHoy()}`}. Montos en colones.`, [
    { table: { headerRows: 1, dontBreakRows: true, widths: [12, '*', 60, 80, 80], body: [encabezados(['', 'Artículo'], ['Cantidad', 'Precio c/u', 'Total']),
      ...filas('Por comprar', articulos.filter((a) => !a.en_canasto)), ...filas('Comprado', comprados),
      [{ text: 'Total', bold: true, fontSize: 11, colSpan: 4 }, { text: '' }, { text: '' }, { text: '' }, num(total, { bold: true, fontSize: 11 })]] }, layout: LINEAS },
  ]);
}

/** Presupuesto del mes en tamaño carta, listo para imprimir o enviar. */
export function pdfPresupuesto(d: DatosMes, nombre: string, categoria: (id: number | null) => string | undefined): Promise<Blob> {
  const { resumen: r, mes } = d;
  const dato = (rot: string, v: number, abajo: string, color = TINTA): Content => ({
    stack: [{ text: rot, color: SUAVE, fontSize: 8.5 }, { text: plata(v), bold: true, fontSize: 15, color, margin: [0, 2, 0, 1] }, { text: abajo, color: SUAVE, fontSize: 8 }],
  });
  const estado = (p: Partida) => (p.sobre ? 'Durante el mes' : `Día ${p.dia}`);
  const filas = (titulo: string, lista: Partida[]): TableCell[][] => (lista.length === 0 ? [] : [
    [{ text: titulo, bold: true, color: PRIMARIO }, { text: '' }, num(lista.reduce((t, p) => t + p.planeado, 0), { bold: true }), num(lista.reduce((t, p) => t + p.real, 0), { bold: true }), num(lista.reduce((t, p) => t + pendienteDe(p), 0), { bold: true })]
      .map((c) => ({ ...(c as object), fillColor: FONDO })) as TableCell[],
    ...lista.map((p): TableCell[] => [
      { text: [p.nombre, ...(categoria(p.categoria_id) && categoria(p.categoria_id) !== p.nombre ? [{ text: `  ${categoria(p.categoria_id)}`, color: SUAVE, fontSize: 8 }] : [])] },
      { text: estado(p), color: SUAVE }, num(p.planeado), num(p.real, p.tipo !== 'ingreso' && p.real > p.planeado ? { color: ROJO } : {}), num(pendienteDe(p), { color: SUAVE })]),
  ]);
  const de = (tipo: Partida['tipo']) => d.partidas.filter((p) => p.tipo === tipo);
  return crear(`Presupuesto de ${nombreMes(mes)}`, `${nombre}. ${d.cerrado ? 'Mes cerrado' : `Al ${fechaDeHoy()}`}. Montos en colones.`, [
      { columns: [
        dato(d.cerrado ? 'Cerró con' : 'Previsto al cierre', r.al_cierre, `Empezó con ${plata(r.inicial)}`, r.al_cierre < 0 ? ROJO : PRIMARIO), dato('Ingresos', r.real.ingresos, `de ${plata(r.plan.ingresos)}`),
        dato('Gastos', r.real.gastos, `de ${plata(r.plan.gastos)}`, r.real.gastos > r.plan.gastos ? ROJO : TINTA), dato('Ahorros', r.real.ahorros, `de ${plata(r.plan.ahorros)}`)], columnGap: 14, margin: [0, 0, 0, 16] },
      { table: { headerRows: 1, dontBreakRows: true, widths: ['*', 76, 76, 76, 76], body: [
        encabezados(['Concepto', 'Cuándo'], ['Presupuesto', 'Real', 'Falta']),
        ...filas('Ingresos', de('ingreso')), ...filas('Gastos del día a día', de('gasto').filter((p) => p.sobre)), ...filas('Gastos fijos', de('gasto').filter((p) => !p.sobre)), ...filas('Deudas', de('deuda')), ...filas('Ahorros', de('ahorro')),
      ] }, layout: LINEAS },
      { columns: [
        ...(d.fuera_de_plan.length ? [{ stack: [subtitulo('Gastos extra'), { table: { dontBreakRows: true, widths: ['*', 70], body: [
          ...d.fuera_de_plan.map((f): TableCell[] => [`${categoria(f.categoria_id) ?? 'Sin categoría'} (${f.cantidad})`, num(f.monto)]), [{ text: 'Total', bold: true }, num(r.extra, { bold: true })]] }, layout: LINEAS }] } as Content] : []),
        { stack: [subtitulo('Por quincena'), { table: { widths: ['*', 66, 66, 66], body: [[{ text: '' }, ...['Entra', 'Sale', 'Queda'].map((t) => ({ text: t, alignment: 'right' as const, color: SUAVE, fontSize: 8.5 }))],
          ...r.quincenas.map((q, n): TableCell[] => [`${n ? 'II' : 'I'} quincena`, num(q.entra), num(q.sale), num(q.queda, { bold: true, color: q.queda < 0 ? ROJO : TINTA })])] }, layout: LINEAS }] } as Content,
      ], columnGap: 22, margin: [0, 14, 0, 0] },
      ...(d.nota ? [{ text: `Nota: ${d.nota}`, color: SUAVE, margin: [0, 14, 0, 0] } as Content] : []),
  ]);
}
