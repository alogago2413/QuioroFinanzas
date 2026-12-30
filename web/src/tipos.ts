import type { Moneda } from '../../shared/dinero.ts';
export interface Usuario { id: number; correo: string; nombre: string; rol: 'usuario' | 'superadmin' }
export interface Estado { usuario: Usuario | null; falta_superadmin: boolean; registro: 'aprobacion' | 'cerrado'; olvido: boolean }
export interface Categoria { id: number; nombre: string; icono: string; color: number; activo: number }
export type TipoCuenta = 'credito' | 'debito' | 'cuenta' | 'efectivo' | 'sinpe';
export interface Cuenta { id: number; nombre: string; tipo: TipoCuenta; institucion: string; ultimos4: string; alias_wallet: string; banco_id: number | null; moneda: Moneda; color: number; limite: number; dia_corte: number; dia_pago: number; activo: number; saldo: number | null; saldo_fecha: string }
export interface Movimiento {
  id: number; tipo: 'gasto' | 'ingreso' | 'transferencia'; fecha: string; hora: string; mes: string; monto: number; moneda: Moneda; monto_crc: number; monto_cuenta: number | null; monto_destino: number | null; cuenta_id: number | null; cuenta_destino_id: number | null;
  categoria_id: number | null; comercio: string; nota: string; origen: 'manual' | 'atajo' | 'presupuesto' | 'importado'; partida_id: number | null; en_presupuesto: number;
}
export interface Ingreso { id: number; nombre: string; fuente: string; monto: number; quincena: 1 | 2; dia: number; cada_pago: number; desde: string; hasta: string | null; activo: number; nota: string }
export interface GastoFijo { id: number; nombre: string; categoria_id: number | null; sobre: number; monto: number; quincena: 1 | 2; dia: number; monto2: number; dia2: number; cada_pago: number; cada_meses: number; desde: string; activo: number; nota: string }
export interface Pago { id: number; fecha: string; monto: number; interes: number; capital: number; movimiento_id: number | null; salario_id: number | null; extra: number; nota: string }
export interface Deuda { id: number; nombre: string; acreedor: string; moneda: Moneda; monto_inicial: number; saldo: number; tasa: number; tasa_sabida: number; cuota: number; cargo: number; por_dias: number; extra: number; empresa_id: number | null; dia: number; inicio: string; en_presupuesto: number; en_planilla: number; activo: number; nota: string; pagos: Pago[] }
export interface Fondo { id: number; nombre: string; lugar: string; moneda: Moneda; color: number; activo: number; nota: string; saldo: number; movimientos: { id: number; fecha: string; monto: number; categoria_id: number | null; nota: string }[] }
export interface Tasa { moneda: Moneda; compra: number; venta: number; automatica: number; fecha: string }
export interface CompraWallet { id: number; tipo: 'gasto' | 'ingreso'; fecha: string; hora: string; monto: number; moneda: Moneda; cuenta_id: number | null; categoria_id: number | null; comercio: string; tarjeta: string; monto_texto: string; moneda_indicada: number }
export interface Perfil { cedula: string; telefono: string; direccion: string; estado_civil: string; ocupacion: string; lugar: string; como_pagar: string; moneda: Moneda; colones: boolean; pago: import('../../shared/periodos.ts').Pago }
