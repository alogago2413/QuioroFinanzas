// Montos en letras para documentos.
import { MONEDAS, type Moneda } from './dinero.ts';

const UNIDADES = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const DECENAS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CENTENAS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];
const menorQueMil = (n: number): string => {
  if (n === 100) return 'cien';
  const r = n % 100;
  return [CENTENAS[Math.floor(n / 100)], r < 30 ? UNIDADES[r] : `${DECENAS[Math.floor(r / 10)]}${r % 10 ? ` y ${UNIDADES[r % 10]}` : ''}`].filter(Boolean).join(' ');
};
const recortar = (t: string) => t.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un');
export function numeroEnLetras(n: number): string {
  if (n === 0) return 'cero';
  const millones = Math.floor(n / 1e6);
  const miles = Math.floor(n % 1e6 / 1000);
  return [millones && (millones === 1 ? 'un millón' : `${recortar(numeroEnLetras(millones))} millones`), miles && (miles === 1 ? 'mil' : `${recortar(menorQueMil(miles))} mil`), menorQueMil(n % 1000)].filter(Boolean).join(' ');
}
export function montoEnLetras(centimos: number, moneda: Moneda): string {
  const entero = Math.floor(centimos / 100);
  const resto = centimos % 100;
  const nombre = moneda === 'CRC' ? (entero === 1 ? 'colón' : 'colones') : moneda === 'USD' ? `${entero === 1 ? 'dólar' : 'dólares'} de los Estados Unidos de América` : `(${MONEDAS[moneda][0]})`;
  return `${recortar(numeroEnLetras(entero))}${entero >= 1e6 && entero % 1e6 === 0 ? ' de' : ''} ${nombre}${resto ? ` con ${String(resto).padStart(2, '0')}/100` : ' exactos'}`;
}
