// Los montos se guardan como enteros en céntimos para no arrastrar errores de redondeo.
export const MONEDAS = {
  CRC: ['Colón costarricense', '₡'], USD: ['Dólar estadounidense', '$'], EUR: ['Euro', '€'], GBP: ['Libra esterlina', '£'], CAD: ['Dólar canadiense', 'CA$'],
  MXN: ['Peso mexicano', 'MX$'], GTQ: ['Quetzal guatemalteco', 'Q'], HNL: ['Lempira hondureño', 'L'], NIO: ['Córdoba nicaragüense', 'C$'], PAB: ['Balboa panameño', 'B/.'],
  DOP: ['Peso dominicano', 'RD$'], COP: ['Peso colombiano', 'COL$'], PEN: ['Sol peruano', 'S/'], CLP: ['Peso chileno', 'CLP$'], ARS: ['Peso argentino', 'AR$'],
  UYU: ['Peso uruguayo', '$U'], BOB: ['Boliviano', 'Bs'], PYG: ['Guaraní paraguayo', '₲'], BRL: ['Real brasileño', 'R$'], CHF: ['Franco suizo', 'CHF'],
  JPY: ['Yen japonés', '¥'], CNY: ['Yuan chino', 'CN¥'], KRW: ['Won surcoreano', '₩'], AUD: ['Dólar australiano', 'A$'],
} as const;
export type Moneda = keyof typeof MONEDAS;
export const CODIGOS = Object.keys(MONEDAS) as [Moneda, ...Moneda[]];
export const simbolo = (m: Moneda): string => MONEDAS[m][1];
/** Céntimos de otra moneda a céntimos de colón. */
export const redondearConversion = (centimos: number, colones: number): number => Math.round(centimos * colones);

export const aCentimos = (valor: number): number => Math.round((valor + Number.EPSILON) * 100);
export const aUnidades = (centimos: number): number => centimos / 100;

/** Formato costarricense: ₡12 500,50. Omite los decimales cuando son cero. */
export function formatoDinero(centimos: number, moneda: Moneda = 'CRC', opciones: { signo?: boolean } = {}): string {
  const absoluto = Math.abs(Math.round(centimos));
  const entero = Math.floor(absoluto / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  const resto = absoluto % 100;
  const signo = centimos < 0 ? '−' : opciones.signo && centimos > 0 ? '+' : '';
  return `${signo}${simbolo(moneda)}${entero}${resto ? `,${resto.toString().padStart(2, '0')}` : ''}`;
}

/** Versión corta para ejes y tarjetas pequeñas: ₡1,2 M, ₡350 mil. */
export function formatoCorto(centimos: number, moneda: Moneda = 'CRC'): string {
  const valor = Math.abs(centimos) / 100;
  const signo = centimos < 0 ? '−' : '';
  const numero = (n: number) => n.toFixed(n < 10 ? 1 : 0).replace('.', ',').replace(',0', '');
  if (valor >= 999_500) return `${signo}${simbolo(moneda)}${numero(valor / 1_000_000)} M`;
  if (valor >= 1000) return `${signo}${simbolo(moneda)}${Math.round(valor / 1000)} mil`;
  return `${signo}${simbolo(moneda)}${Math.round(valor)}`;
}

/**
 * Interpreta un monto escrito por una persona o enviado por Atajos ("₡12.500,00", "CRC 12,500.00",
 * "$8.99", "12500"). Con un solo separador seguido de exactamente tres dígitos se toma como miles.
 * Devuelve null si no hay un monto válido.
 */
export function leerMonto(entrada: unknown): { centimos: number; moneda: Moneda | null } | null {
  if (typeof entrada === 'number') {
    return Number.isFinite(entrada) ? { centimos: aCentimos(entrada), moneda: null } : null;
  }
  if (typeof entrada !== 'string') return null;
  const texto = entrada.trim();
  const codigo = CODIGOS.find((c) => new RegExp(`(^|[^a-z])${c}([^a-z]|$)`, 'i').test(texto));
  // Sin código, los símbolos compuestos (MX$, RD$) se miran antes que el "$" solo.
  const moneda: Moneda | null = codigo ?? (/₡|colon/i.test(texto) ? 'CRC' : /€/.test(texto) ? 'EUR' : /£/.test(texto) ? 'GBP'
    : CODIGOS.find((c) => /.[$¥]$/.test(simbolo(c)) && texto.toUpperCase().startsWith(simbolo(c))) ?? (/\$/.test(texto) ? 'USD' : null));
  const negativo = /^[^\d]*[-−(]/.test(texto);
  const grupos = texto.match(/\d[\d.,'’\s\u00a0\u202f]*/g);
  if (!grupos || grupos.length !== 1) return null;
  let numero = grupos[0].replace(/['’\s\u00a0\u202f]/g, '').replace(/[.,]+$/, '');
  const ultimo = Math.max(numero.lastIndexOf('.'), numero.lastIndexOf(','));
  if (ultimo >= 0) {
    const separador = numero[ultimo]!;
    const decimales = numero.length - ultimo - 1;
    const repeticiones = numero.split(separador).length - 1;
    const hayOtro = numero.includes(separador === '.' ? ',' : '.');
    const esDecimal = repeticiones === 1 && (hayOtro || decimales !== 3);
    numero = esDecimal
      ? `${numero.slice(0, ultimo).replace(/[.,]/g, '')}.${numero.slice(ultimo + 1)}`
      : numero.replace(/[.,]/g, '');
  }
  const valor = Number(numero);
  if (!Number.isFinite(valor)) return null;
  return { centimos: aCentimos(negativo ? -valor : valor), moneda };
}
