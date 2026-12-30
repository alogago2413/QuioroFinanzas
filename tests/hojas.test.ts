import { describe, expect, it } from 'vitest';
import { leerRenglones, seccionDe } from '../shared/compras.ts';
import { COLUMNAS, leerExtracto, leerFecha } from '../web/src/extracto.ts';
import { leerHoja, reconocer } from '../web/src/hoja.ts';

const archivo = (t: string | Uint8Array<ArrayBuffer>) => new File([t], 'banco.csv');
describe('estado de cuenta del banco', () => {
  it('encuentra los títulos, separa débito y crédito, y deja fuera saldos y totales', async () => {
    const t = await leerHoja(archivo('Cuenta;CR00\nPeríodo;diciembre\n\nFecha;Documento;Descripción;Débitos;Créditos;Saldo\n03/12/2026;11;"SÚPER; LA COLINA";12.500,50;;100.000,00\n15/12/2026;12;PLANILLA 4000 1234 5678 9010;0,00;"450.000,00";550.000,00\n;;Total;12.500,50;450.000,00;\n'));
    const r = reconocer(t, COLUMNAS);
    expect(leerExtracto(t, r.titulos, r.columnas, 'ingreso')).toEqual([{ fecha: '2026-12-03', tipo: 'gasto', monto: 12_500_50, comercio: 'SÚPER; LA COLINA' }, { fecha: '2026-12-15', tipo: 'ingreso', monto: 450_000_00, comercio: 'PLANILLA •• 9010' }]);
  });
  it('entiende un solo monto con signo, el mes primero y las tildes de Windows', async () => {
    const bytes = new Uint8Array([...'Fecha,Descripci\u00f3n,Monto\n12/03/2026,Caf\u00e9,"1,250.75"\n12/28/2026,Pago,"(5,000.00)"\n'].map((c) => c.charCodeAt(0)));
    const t = await leerHoja(archivo(bytes));
    const r = reconocer(t, COLUMNAS);
    expect(leerExtracto(t, r.titulos, r.columnas, 'gasto')).toEqual([{ fecha: '2026-12-03', tipo: 'gasto', monto: 1250_75, comercio: 'Café' }, { fecha: '2026-12-28', tipo: 'ingreso', monto: 5000_00, comercio: 'Pago' }]);
  });
  it('lee las fechas como las escribe cada banco', () => {
    expect(['2026-12-03', '20261203', '3/12/26', '03-DIC-2026', '3 de diciembre de 2026', '2026-12-03 10:22', '31/02/2026', 'Total'].map((f) => leerFecha(f))).toEqual([...Array(6).fill('2026-12-03'), null, null]);
  });
  it('avisa cuando el archivo no sirve', async () => {
    await expect(leerHoja(archivo('%PDF-1.7'))).rejects.toThrow('PDF');
    await expect(leerHoja(archivo(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])))).rejects.toThrow('antiguo');
    await expect(leerHoja(archivo('solo una línea'))).rejects.toThrow('no tiene datos');
  });
});
describe('listas de compras', () => {
  it('lee cantidades y medidas como la gente las escribe', () => {
    expect(leerRenglones('2 kg de arroz\n- leche x6, pan; 1,5 kg tomate\nArroz, 2 kg\n3 latas de atún')).toEqual([
      { nombre: 'Arroz', cantidad: 2, unidad: 'kg' }, { nombre: 'Leche', cantidad: 6, unidad: '' }, { nombre: 'Pan', cantidad: 1, unidad: '' }, { nombre: 'Tomate', cantidad: 1.5, unidad: 'kg' }, { nombre: 'Arroz', cantidad: 2, unidad: 'kg' }, { nombre: 'Atún', cantidad: 3, unidad: 'lata' }]);
  });
  it('sabe en qué pasillo va cada cosa', () => {
    expect(['Papas', 'Papas tostadas', 'Jugo de naranja', 'Jabón de lavar', 'Atún', 'Tornillos'].map(seccionDe)).toEqual(['Frutas y verduras', 'Snacks y dulces', 'Bebidas', 'Limpieza', 'Abarrotes', 'Otros']);
  });
});
