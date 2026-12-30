import normal from './fuentes/hanken-grotesk-400.ttf?url';
import negrita from './fuentes/hanken-grotesk-700.ttf?url';
import pdfMake from 'pdfmake/build/pdfmake.js';
import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { formatoDinero } from '../../shared/dinero.ts';
import { MARCA, LOGO } from '../../shared/marca.ts';
import { fechaCorta, fechaLarga, nombreMes } from '../../shared/fechas.ts';
import { pendienteDe, type Partida } from '../../shared/presupuesto.ts';
import { cuantoDe, totalDe, type Articulo, type Lista } from './lista.ts';
import { SECCIONES } from '../../shared/compras.ts';
import type { DatosMes } from './pages/plan.tsx';

const TINTA = '#12262d', LINEA = '#d9e2e4';
export const SUAVE = '#5b6f77', PRIMARIO = '#0b7a75', FONDO = '#eef4f4', ROJO = '#b3341f';
/** La letra del documento no trae el símbolo del colón: la moneda se aclara una vez, arriba. */
export const plata = (v: number) => formatoDinero(v).replace('₡', '');
export const num = (v: number, extra: object = {}): TableCell => ({ text: plata(v), alignment: 'right', noWrap: true, ...extra });
export const subtitulo = (text: string): Content => ({ text, bold: true, fontSize: 12, margin: [0, 0, 0, 6] });
export const encabezados = (izquierda: string[], derecha: string[]): TableCell[] => [...izquierda.map((text) => ({ text })), ...derecha.map((text) => ({ text, alignment: 'right' as const }))].map((c) => ({ ...c, color: SUAVE, fontSize: 8.5 }));
export const OSCURO = '#24414a';
/** Tabla con encabezado oscuro, cuadrícula y filas alternas. */
export const CUADRO = { hLineWidth: () => 0.5, vLineWidth: () => 0.5, hLineColor: () => LINEA, vLineColor: () => LINEA, paddingTop: () => 4.5, paddingBottom: () => 4.5, paddingLeft: () => 6, paddingRight: () => 6, fillColor: (fila: number) => (fila === 0 ? OSCURO : fila % 2 ? null : '#f5f9f9') };
export const cabecera = (izquierda: string[], derecha: string[]): TableCell[] => [...izquierda.map((text) => ({ text })), ...derecha.map((text) => ({ text, alignment: 'right' as const }))].map((c) => ({ ...c, color: '#ffffff', bold: true, fontSize: 8.5 }));
export const LINEAS = { hLineWidth: () => 0.6, vLineWidth: () => 0, hLineColor: () => LINEA, paddingTop: () => 3.4, paddingBottom: () => 3.4 };
const fechaDeHoy = () => new Date().toLocaleDateString('es-CR', { dateStyle: 'long' });

/** Hoja carta con el estilo de Quioro o, con `recibo`, una hoja pequeña que mide lo que ocupa el contenido. Sin `bajada`, el contenido trae su propio encabezado. */
export function crear(titulo: string, bajada: string | null, content: Content[], recibo = false): Promise<Blob> {
  const url = (x: string) => new URL(x, window.location.origin).href;
  pdfMake.addFonts({ Hanken: { normal: url(normal), bold: url(negrita), italics: url(normal), bolditalics: url(negrita) } });
  const doc: TDocumentDefinitions = {
    ...(recibo ? { pageSize: { width: 260, height: 'auto' }, pageMargins: [14, 14, 14, 14] } : { pageSize: 'LETTER', pageMargins: [40, 62, 40, 44] }),
    info: { title: titulo }, defaultStyle: { font: 'Hanken', fontSize: recibo ? 8.7 : 9.5, color: TINTA },
    header: recibo ? undefined : { columns: [{ svg: LOGO, width: 32 }, { text: MARCA, bold: true, fontSize: 14, color: PRIMARIO, margin: [0, 8, 0, 0] }], columnGap: 7, margin: [40, 18, 40, 0] },
    footer: recibo ? undefined : (pagina, total) => ({ columns: [{ text: MARCA }, { text: `Página ${pagina} de ${total}`, alignment: 'right' }], margin: [40, 14, 40, 0], fontSize: 8, color: SUAVE }),
    content: recibo
      ? [{ svg: LOGO, width: 46, alignment: 'center', margin: [0, 0, 0, 6] }, { table: { widths: ['*'], body: [[{ stack: [{ text: titulo.toUpperCase(), bold: true, fontSize: 12 }, { text: bajada ?? '', fontSize: 8.5, color: '#dfeeee' }], alignment: 'center', color: '#ffffff', fillColor: OSCURO, margin: [0, 5, 0, 5] }]] }, layout: 'noBorders', margin: [0, 0, 0, 7] }, ...content]
      : bajada === null ? content : [{ text: titulo, bold: true, fontSize: 20 }, { text: bajada, color: SUAVE, margin: [0, 3, 0, 14] }, ...content],
  };
  return pdfMake.createPdf(doc).getBlob();
}

/** Lista de compras con casillas: impresa sirve para llevarla a la tienda y, ya comprada, como comprobante. */
export function pdfLista(l: Lista, articulos: Articulo[], destino: string, disponible: number | null): Promise<Blob> {
  const casilla = (lleno: boolean): TableCell => ({ canvas: [
    { type: 'rect', x: 0, y: 1.5, w: 10, h: 10, r: 2, lineWidth: 0.9, lineColor: lleno ? PRIMARIO : SUAVE, ...(lleno ? { color: PRIMARIO } : {}) },
    ...(lleno ? [{ type: 'polyline' as const, lineWidth: 1.4, lineColor: '#ffffff', points: [{ x: 2.4, y: 6.8 }, { x: 4.4, y: 8.8 }, { x: 7.8, y: 4.4 }] }] : []),
  ] });
  const cantidad = (a: Articulo): TableCell => ({ text: cuantoDe(a.cantidad, a.unidad), alignment: 'right' });
  const comprados = articulos.filter((a) => a.en_canasto);
  const faltan = articulos.filter((a) => !a.en_canasto);
  const total = comprados.reduce((t, a) => t + totalDe(a), 0);
  const nombre = (a: Articulo): TableCell => ({ stack: [{ text: a.nombre }, ...(a.nota || a.lugar ? [{ text: [a.nota, a.lugar].filter(Boolean).join(', '), fontSize: 8, color: SUAVE }] : [])] });
  const dato = (rot: string, valor: string): Content => ({ stack: [{ text: rot, color: SUAVE, fontSize: 8.5 }, { text: valor.charAt(0).toUpperCase() + valor.slice(1), bold: true, fontSize: 11, margin: [0, 2, 0, 0] }] });
  const datos: Content[] = [
    dato('Dónde', l.lugar || 'Sin indicar'), dato(l.cerrada ? 'Fecha' : 'Mes', l.cerrada ? fechaLarga(l.cerrada) : nombreMes(l.periodo)), dato('Se carga a', destino),
    l.cerrada ? dato('Pagado', `${plata(l.total)} colones`) : disponible != null ? dato('Disponible', `${plata(disponible)} colones`) : dato('Artículos', String(articulos.length)),
  ];
  const franja: Content = { table: { widths: ['*', '*', '*', '*'], body: [datos.map((c) => ({ ...(c as object), fillColor: FONDO, margin: [8, 7, 8, 7] })) as TableCell[]] }, layout: 'noBorders', margin: [0, 0, 0, 16] };
  const contenido: Content[] = [franja];
  if (faltan.length) {
    // Antes de comprar, el precio va en blanco para escribirlo a mano en la tienda.
    contenido.push(subtitulo(l.cerrada ? `No se compró (${faltan.length})` : `Por comprar (${faltan.length})`), {
      table: { headerRows: 1, dontBreakRows: true, widths: l.cerrada ? [12, '*', 60] : [12, '*', 60, 90], body: [cabecera(['', 'Artículo'], l.cerrada ? ['Cantidad'] : ['Cantidad', 'Precio']),
        // Por pasillo, para no devolverse en la tienda.
        ...SECCIONES.flatMap((s) => { const suyos = faltan.filter((a) => a.seccion === s); const ancho = l.cerrada ? 3 : 4; return suyos.length ? [[{ text: s, bold: true, fontSize: 8.5, color: PRIMARIO, colSpan: ancho, margin: [0, 3, 0, 0] }, ...Array.from({ length: ancho - 1 }, () => ({ text: '' }))] as TableCell[], ...suyos.map((a): TableCell[] => [casilla(false), nombre(a), cantidad(a), ...(l.cerrada ? [] : [{ text: '' }])])] : []; })] }, layout: CUADRO, margin: [0, 0, 0, 16] });
  }
  if (comprados.length) {
    contenido.push(subtitulo(`${l.cerrada ? 'Comprado' : 'En el canasto'} (${comprados.length})`), {
      table: { headerRows: 1, dontBreakRows: true, widths: [12, '*', 60, 80, 85], body: [cabecera(['', 'Artículo'], ['Cantidad', 'Precio c/u', 'Total']),
        ...comprados.map((a): TableCell[] => [casilla(true), nombre(a), cantidad(a), a.precio ? num(a.precio) : { text: '' }, totalDe(a) ? num(totalDe(a), { bold: true }) : { text: '' }]),
        [{ text: 'Total de los artículos', bold: true, colSpan: 4, alignment: 'right' }, { text: '' }, { text: '' }, { text: '' }, num(total, { bold: true, fontSize: 11 })]] }, layout: CUADRO, margin: [0, 0, 0, 10] });
    if (l.cerrada && l.total !== total) contenido.push({ text: `La factura fue de ${plata(l.total)}: ${plata(Math.abs(l.total - total))} ${l.total > total ? 'más' : 'menos'} que la suma de los artículos.`, color: SUAVE, fontSize: 9 });
    // Con más de un lugar, cuánto se fue en cada uno.
    const porLugar = [...Map.groupBy(comprados, (a) => a.lugar || l.lugar || 'Sin indicar')];
    if (porLugar.length > 1) contenido.push({ stack: [subtitulo('Por lugar'), { table: { widths: ['*', 85], body: porLugar.map(([n, x]): TableCell[] => [{ text: `${n} (${x.length})` }, num(x.reduce((t, a) => t + totalDe(a), 0))]) }, layout: LINEAS }], unbreakable: true, margin: [0, 8, 0, 0] });
  }
  return crear(l.nombre, `Lista de compras. ${l.cerrada ? 'Compra terminada' : `Al ${fechaDeHoy()}`}. Montos en colones.`, contenido);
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
  const extras = d.movimientos.filter((m) => m.tipo === 'gasto' && !m.partida_id).sort((a, b) => (categoria(a.categoria_id) ?? '~').localeCompare(categoria(b.categoria_id) ?? '~') || a.fecha.localeCompare(b.fecha));
  const porTipo = (l: Partida[]) => [...l].sort((a, b) => (categoria(a.categoria_id) ?? '~').localeCompare(categoria(b.categoria_id) ?? '~') || a.dia - b.dia);
  const de = (tipo: Partida['tipo']) => d.partidas.filter((p) => p.tipo === tipo);
  return crear(`Presupuesto de ${nombreMes(mes)}`, `${nombre}. ${d.cerrado ? 'Mes cerrado' : `Al ${fechaDeHoy()}`}. Montos en colones.`, [
      { columns: [
        dato(d.cerrado ? 'Cerró con' : 'Previsto al cierre', r.al_cierre, `Empezó con ${plata(r.inicial)}`, r.al_cierre < 0 ? ROJO : PRIMARIO), dato('Ingresos', r.real.ingresos, `de ${plata(r.plan.ingresos)}`),
        dato('Gastos', r.real.gastos, `de ${plata(r.plan.gastos)}`, r.real.gastos > r.plan.gastos ? ROJO : TINTA), dato('Ahorros', r.real.ahorros, `de ${plata(r.plan.ahorros)}`)], columnGap: 14, margin: [0, 0, 0, 16] },
      { table: { headerRows: 1, dontBreakRows: true, widths: ['*', 76, 76, 76, 76], body: [
        encabezados(['Concepto', 'Cuándo'], ['Presupuesto', 'Real', 'Falta']),
        ...filas('Ingresos', de('ingreso').filter((p) => !p.extra)), ...filas('Ingresos extra previstos', de('ingreso').filter((p) => p.extra)), ...filas('Gastos fijos', porTipo(de('gasto').filter((p) => !p.sobre && !p.extra))), ...filas('Gastos del día a día', de('gasto').filter((p) => p.sobre)), ...filas('Gastos extra previstos', porTipo(de('gasto').filter((p) => p.extra && !p.sobre))), ...filas('Deudas', de('deuda')), ...filas('Ahorros', de('ahorro')),
      ] }, layout: LINEAS },
      { columns: [
        ...(extras.length ? [{ stack: [subtitulo('Gastos extra'), { table: { dontBreakRows: true, widths: [34, '*', 66], body: [
          ...extras.map((m): TableCell[] => [{ text: fechaCorta(m.fecha), color: SUAVE }, { text: [m.nombre || 'Sin descripción', { text: `  ${categoria(m.categoria_id) ?? 'Sin categoría'}`, color: SUAVE, fontSize: 8 }] }, num(m.monto)]), [{ text: 'Total', bold: true, colSpan: 2 }, { text: '' }, num(r.extra, { bold: true })]] }, layout: LINEAS }] } as Content] : []),
        ...(r.periodos.length < 2 ? [] : [{ stack: [subtitulo({ quincenal: 'Por quincena', bisemanal: 'Cada dos semanas', semanal: 'Por semana', mensual: '' }[d.forma]), { table: { widths: ['*', 54, 54, 54], body: [[{ text: '' }, ...['Entra', 'Sale', 'Queda'].map((t) => ({ text: t, alignment: 'right' as const, color: SUAVE, fontSize: 8.5 }))],
          ...r.periodos.map((q): TableCell[] => [q.nombre, num(q.entra), num(q.sale), num(q.queda, { bold: true, color: q.queda < 0 ? ROJO : TINTA })])] }, layout: LINEAS }] } as Content]),
      ], columnGap: 22, margin: [0, 14, 0, 0] },
      ...(d.nota ? [{ text: `Nota: ${d.nota}`, color: SUAVE, margin: [0, 14, 0, 0] } as Content] : []),
  ]);
}
