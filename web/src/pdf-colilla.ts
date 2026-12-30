import type { Content, TableCell } from 'pdfmake/interfaces';
import { aCentimos } from '../../shared/dinero.ts';
import { fechaLarga, nombreMes } from '../../shared/fechas.ts';
import { pagosDeSalario, porSemanas } from '../../shared/periodos.ts';
import type { Componente } from '../../shared/planilla.ts';
import type { Empresa } from './pages/empresas.tsx';
import type { Salario } from './pages/salarios.tsx';
import type { Perfil } from './tipos.ts';
import { CUADRO, FONDO, OSCURO, PRIMARIO, SUAVE, cabecera, crear, num, plata } from './pdf.ts';

/** Colilla de pago en hoja carta: ingresos a la izquierda, deducciones a la derecha y el neto abajo. */
export function pdfColilla(s: Salario, nombre: string, perfil: Perfil, empresa: Empresa): Promise<Blob> {
  const periodo = nombreMes(`${s.anio}-${String(s.mes).padStart(2, '0')}`);
  const Periodo = periodo.charAt(0).toUpperCase() + periodo.slice(1);
  const fila = (c: Componente): TableCell[] => [{ text: [c.nombre, ...(c.tasa > 0 ? [{ text: `  ${c.tasa.toLocaleString('es-CR')} %`, color: SUAVE, fontSize: 8 }] : [])] }, num(aCentimos(c.monto))];
  const grupo = (titulo: string, lista: Componente[]): TableCell[][] => (lista.length ? [[{ text: titulo, bold: true, color: PRIMARIO, colSpan: 2, fontSize: 8.5 }, { text: '' }], ...lista.map(fila)] : []);
  const cuadro = (titulo: string, filas: TableCell[][], total: string, monto: number): Content => ({
    table: { headerRows: 1, dontBreakRows: true, widths: ['*', 66], body: [cabecera([titulo], ['Monto']), ...filas, [{ text: total, bold: true, fillColor: FONDO }, num(monto, { bold: true, fillColor: FONDO })]] }, layout: { ...CUADRO, fillColor: (n: number) => (n === 0 ? OSCURO : null) },
  });
  const de = (f: (c: Componente) => boolean) => s.componentes.filter(f);
  const dato = (rot: string, valor: string): TableCell => ({ stack: [{ text: rot, color: SUAVE, fontSize: 8 }, { text: valor || ' ', bold: true, margin: [0, 1, 0, 0] }], margin: [3, 1, 3, 1] });
  const datos = [['Nombre', nombre], ['Cédula', perfil.cedula], ['Puesto', empresa.puesto || perfil.ocupacion], ['Periodo', Periodo], ['Fecha de pago', fechaLarga(s.fecha_pago)], ['Montos en', 'Colones']].filter(([, v]) => v) as [string, string][];
  while (datos.length % 3) datos.push(['', '']);
  const linea = { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => '#d9e2e4', vLineColor: () => '#d9e2e4' };
  const pagos = pagosDeSalario(s, `${s.anio}-${String(s.mes).padStart(2, '0')}`, perfil.pago);
  const partes: [string, number][] = pagos.length < 2 ? [] : porSemanas(perfil.pago.forma) ? [[`En ${pagos.length} pagos de`, pagos[0]!.monto]] : [['I quincena', s.primera], ['II quincena', s.segunda]];
  const pie = (rot: string, v: number): TableCell => ({ stack: [{ text: rot, color: SUAVE, fontSize: 8.5 }, { text: plata(v), bold: true, fontSize: 12, margin: [0, 2, 0, 0] }], margin: [8, 7, 8, 7] });
  return crear(`Colilla de pago, ${periodo}`, null, [
    { table: { widths: ['*', 'auto'], body: [[
      { stack: [{ text: empresa.nombre, bold: true, fontSize: 14 }, { text: 'Comprobante de salario', fontSize: 9, color: '#dfeeee', margin: [0, 2, 0, 0] }], margin: [12, 11, 0, 11] },
      { stack: [{ text: 'COLILLA DE PAGO', bold: true, fontSize: 11 }, { text: Periodo, fontSize: 10, color: '#dfeeee', margin: [0, 2, 0, 0] }], alignment: 'right', margin: [0, 11, 12, 11] },
    ].map((c) => ({ ...c, color: '#ffffff', fillColor: OSCURO })) as TableCell[]] }, layout: 'noBorders' },
    { table: { widths: ['*', '*', '*'], body: Array.from({ length: datos.length / 3 }, (_, i) => datos.slice(i * 3, i * 3 + 3).map(([a, b]) => dato(a, b))) }, layout: linea, margin: [0, 0, 0, 14] },
    { columns: [
      cuadro('Ingresos', de((c) => c.clase === 'ingreso').map(fila), 'Salario bruto', s.bruto),
      cuadro('Deducciones', [...grupo('De ley', de((c) => c.clase === 'deduccion' && c.de_ley)), ...grupo('Otras deducciones y préstamos', de((c) => c.clase === 'deduccion' && !c.de_ley))], 'Total de deducciones', s.de_ley + s.voluntarias),
    ], columnGap: 12, margin: [0, 0, 0, 14] },
    { unbreakable: true, stack: [
      { table: { widths: ['*', '*', ...partes.map(() => '*'), 128], body: [[pie('Salario bruto', s.bruto), pie('Deducciones', s.de_ley + s.voluntarias), ...partes.map(([rot, v]) => pie(rot, v)),
        { stack: [{ text: 'NETO A RECIBIR', fontSize: 8.5 }, { text: plata(s.neto), bold: true, fontSize: 16, margin: [0, 1, 0, 0] }], alignment: 'right', color: '#ffffff', fillColor: PRIMARIO, margin: [8, 6, 8, 6] }]] }, layout: linea },
      ...(s.nota ? [{ text: `Nota: ${s.nota}`, margin: [0, 10, 0, 0] } as Content] : []),
      { text: 'Generada en Quioro Finanzas con los datos registrados por la persona. No sustituye la colilla oficial del patrono.', color: SUAVE, fontSize: 8, margin: [0, 12, 0, 0] }] },
  ]);
}
