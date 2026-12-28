import { formatoDinero, type Moneda } from '../../shared/dinero.ts';
import { usar } from './api.ts';
import type { Cuenta, Perfil, Tasa } from './tipos.ts';
import type { Campo, Valores } from './ui/base.tsx';

/** La moneda en la que la persona anota siempre, salvo que diga otra. */
export const usarMoneda = (): Moneda => usar<Perfil>('/perfil').data?.moneda ?? 'CRC';
export const monedaCuenta = (cuentas: Cuenta[], id: unknown): Moneda => cuentas.find((c) => c.id === id)?.moneda ?? 'CRC';

/** Pasa un monto a otra moneda con el tipo de cambio de la persona. Lo que recibe va a compra; lo que gasta, a venta. */
function convertir(monto: number, de: Moneda, a: Moneda, tasas: Tasa[], entra: boolean): number {
  const t = (m: Moneda, lado: 'compra' | 'venta') => (m === 'CRC' ? 1 : tasas.find((x) => x.moneda === m)?.[lado] ?? 0);
  const divisor = t(a, entra ? 'venta' : 'compra');
  return divisor ? Math.round(monto * t(de, entra ? 'compra' : 'venta') / divisor) : 0;
}
const estimado = (n: number, m: Moneda) => (n ? `Si lo deja vacío se usa su tipo de cambio: ${formatoDinero(n, m)}.` : 'No hay tipo de cambio para calcularlo. Escríbalo.');

/** Se pide solo cuando la compra viene en una moneda y la cuenta o tarjeta lleva otra. */
export const campoCobrado = (cuentas: Cuenta[], tasas: Tasa[]): Campo => ({
  n: 'cobrado', e: 'Cuánto le cobraron de verdad', t: 'monto', opcional: true, moneda: (v) => monedaCuenta(cuentas, v.cuenta_id),
  si: (v) => v.tipo !== 'transferencia' && v.moneda !== monedaCuenta(cuentas, v.cuenta_id),
  ayuda: (v) => { const m = monedaCuenta(cuentas, v.cuenta_id); return estimado(convertir(v.monto as number, v.moneda as Moneda, m, tasas, v.tipo === 'ingreso'), m); },
});
export const campoRecibido = (cuentas: Cuenta[], tasas: Tasa[]): Campo => ({
  n: 'recibido', e: 'Cuánto entró a la otra', t: 'monto', opcional: true, moneda: (v) => monedaCuenta(cuentas, v.cuenta_destino_id),
  si: (v) => v.tipo === 'transferencia' && Boolean(v.cuenta_destino_id) && v.moneda !== monedaCuenta(cuentas, v.cuenta_destino_id),
  ayuda: (v) => { const m = monedaCuenta(cuentas, v.cuenta_destino_id); return estimado(convertir(v.monto as number, v.moneda as Moneda, m, tasas, m !== 'CRC'), m); },
});
/** Un monto cobrado deja de valer si cambia la compra o la forma de pago. */
export const olvidarCobrado = (v: Valores, n: string): Valores => (['monto', 'moneda', 'cuenta_id', 'cuenta_destino_id', 'tipo'].includes(n) ? { ...v, cobrado: 0, recibido: 0 } : v);
export const cuerpoCobro = (v: Valores, cuentas: Cuenta[]) => ({
  cobrado: v.tipo !== 'transferencia' && v.moneda !== monedaCuenta(cuentas, v.cuenta_id) ? v.cobrado || null : null,
  recibido: v.tipo === 'transferencia' && v.moneda !== monedaCuenta(cuentas, v.cuenta_destino_id) ? v.recibido || null : null,
});
