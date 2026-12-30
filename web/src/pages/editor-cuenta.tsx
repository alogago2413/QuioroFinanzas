import { MONEDAS } from '../../../shared/dinero.ts';
import { usar, usarAccion } from '../api.ts';
import { usarMoneda } from '../cobro.ts';
import type { Cuenta, Tasa, TipoCuenta } from '../tipos.ts';
import { Borrar } from '../ui/borrar.tsx';
import { Carga, esTarjeta, Formulario, opcionesMoneda, TIPO_CUENTA, Ventana, type Campo, type Opciones, type Valores } from '../ui/base.tsx';

/** Débito y SINPE ligados gastan de la cuenta: no llevan un saldo aparte. */
export const usaBanco = (c: { tipo: string; banco_id?: unknown }) => Boolean(c.banco_id) && c.tipo !== 'credito' && c.tipo !== 'cuenta';
const debe = (tipo: unknown) => tipo === 'credito';

export function BorrarCuenta({ c, cerrar }: { c: Cuenta; cerrar: () => void }) {
  return <Borrar que={esTarjeta(c.tipo) ? 'tarjeta' : 'cuenta'} ruta={`/cuentas/${c.id}`} listo={`${c.nombre}: borrada`} cerrar={cerrar}>Se borrará “{c.nombre}”. Si ya tiene movimientos no se puede borrar: ábrala con Editar y apague “Activa”, así se oculta sin perder el historial.</Borrar>;
}

/** Una tarjeta es con qué se paga; una cuenta es dónde está el dinero. Cada una tiene su formulario. */
export function EditorCuenta({ clase, c, inicial, cerrar }: { clase: 'tarjeta' | 'cuenta'; c?: Cuenta; inicial?: Partial<Cuenta>; cerrar: () => void }) {
  const cuentas = usar<Cuenta[]>('/cuentas');
  const tasas = usar<Tasa[]>('/tasas');
  const principal = usarMoneda();
  const accion = usarAccion();
  const nombre = clase === 'tarjeta' ? 'tarjeta' : 'cuenta';
  const titulo = c ? `Editar ${nombre}` : `Nueva ${nombre}`;
  if (!cuentas.data || !tasas.data) return <Ventana titulo={titulo} cerrar={cerrar}><Carga error={cuentas.error ?? tasas.error} /></Ventana>;
  const bancos = cuentas.data.filter((x) => x.tipo === 'cuenta' && x.id !== c?.id && (x.activo || x.id === c?.banco_id));
  const monedas = opcionesMoneda(tasas.data, principal, c?.moneda);
  const tipos: Opciones = c ? (['credito', 'debito', 'cuenta', 'sinpe'] as TipoCuenta[]).map((t) => [t, TIPO_CUENTA[t]])
    : clase === 'tarjeta' ? [['credito', 'Crédito'], ['debito', 'Débito']] : [['cuenta', 'Cuenta de banco'], ['sinpe', 'SINPE Móvil']];
  const tarjeta = (v: Valores) => esTarjeta(v.tipo as string);
  const conSaldo = (v: Valores) => !c && !usaBanco(v as { tipo: string });
  const campos: Campo[] = [
    { n: 'tipo', e: 'Tipo', t: c ? 'lista' : 'segmento', op: tipos, ayuda: c ? 'Si la registró como tarjeta y en realidad es una cuenta, o al revés, cámbielo aquí.' : undefined },
    { n: 'nombre', e: clase === 'tarjeta' ? 'Nombre de la tarjeta' : 'Nombre de la cuenta', t: 'texto', max: 60, ayuda: clase === 'tarjeta' ? 'Como usted la reconoce, por ejemplo Visa dorada.' : 'Como usted la reconoce, por ejemplo Ahorros en colones. No escriba el número completo.' },
    { n: 'institucion', e: 'Banco', t: 'texto', opcional: true, max: 60, media: true },
    { n: 'ultimos4', e: 'Últimos 4 dígitos', t: 'texto', opcional: true, max: 4, media: true, si: (v) => tarjeta(v) || v.tipo === 'cuenta', ayuda: (v) => (tarjeta(v) ? 'Solo esos cuatro.' : 'De la cuenta IBAN, solo esos cuatro.') },
    { n: 'banco_id', e: '¿Está ligada a una cuenta?', t: 'lista', opcional: true, si: (v) => v.tipo !== 'cuenta' && bancos.length > 0, op: [['', 'No está ligada'], ...bancos.map((x): [number, string] => [x.id, x.nombre])],
      ayuda: (v) => (debe(v.tipo) ? 'Es la cuenta desde la que la paga. Las compras no la rebajan hasta que pague la tarjeta.' : 'Lo que pague así se rebaja de esa cuenta.') },
    { n: 'moneda', e: 'Moneda', t: 'lista', op: monedas, si: (v) => monedas.length > 1 && !usaBanco(v as { tipo: string }) },
    { n: 'lleva', e: clase === 'tarjeta' ? '¿Quiere llevar el saldo de esta tarjeta?' : '¿Quiere llevar el saldo de esta cuenta?', t: 'si', si: conSaldo, ayuda: 'Si lo enciende, Quioro suma y resta con cada movimiento. Si no, solo guarda los movimientos.' },
    { n: 'saldo', e: 'Saldo de hoy', t: 'monto', opcional: true, si: (v) => conSaldo(v) && Boolean(v.lleva), ayuda: (v) => (debe(v.tipo) ? 'Lo que debe en este momento.' : 'Lo que muestra su banco en este momento.') },
    { n: 'limite', e: 'Límite de crédito', t: 'monto', opcional: true, si: (v) => debe(v.tipo) },
    { n: 'dia_corte', e: 'Día de corte', t: 'dia', opcional: true, media: true, si: (v) => debe(v.tipo) }, { n: 'dia_pago', e: 'Día de pago', t: 'dia', opcional: true, media: true, si: (v) => debe(v.tipo) },
    { n: 'color', e: 'Color', t: 'color' },
    { n: 'alias_wallet', e: 'Cómo llega desde Wallet', t: 'texto', opcional: true, max: 80, mas: true, si: tarjeta, ayuda: 'El nombre que manda el iPhone. Se llena solo cuando usted dice cuál tarjeta es al aprobar una compra.' },
    { n: 'activo', e: 'Activa', t: 'si', si: () => Boolean(c), ayuda: 'Apáguela para ocultarla sin perder el historial.' },
  ];
  return (
    <Ventana titulo={titulo} cerrar={cerrar}>
      <Formulario boton="Guardar" cerrar={cerrar} ocupado={accion.isPending} campos={campos}
        inicial={{ tipo: clase === 'tarjeta' ? 'credito' : 'cuenta', nombre: '', institucion: '', ultimos4: '', alias_wallet: '', banco_id: null, moneda: principal, color: clase === 'tarjeta' ? 1 : 3, limite: 0, dia_corte: 0, dia_pago: 0, ...inicial, ...c, lleva: false, saldo: 0, activo: c ? Boolean(c.activo) : true }}
        guardar={(v) => {
          const { tipo, nombre: n, institucion, ultimos4, alias_wallet, banco_id, moneda, color, limite, dia_corte, dia_pago, activo } = v;
          const saldo = conSaldo(v) && v.lleva ? Number(v.saldo) * (debe(tipo) ? -1 : 1) || 0 : null;
          accion.mutate({ ruta: c ? `/cuentas/${c.id}` : '/cuentas', metodo: c ? 'PUT' : 'POST', listo: 'Guardado', cuerpo: { tipo, nombre: n, institucion, ultimos4, alias_wallet, banco_id: tipo === 'cuenta' ? null : banco_id, moneda, color, limite, dia_corte, dia_pago, activo, ...(c ? {} : { saldo }) } }, { onSuccess: cerrar });
        }} />
    </Ventana>
  );
}

export function AjustarSaldo({ c, cerrar }: { c: Cuenta; cerrar: () => void }) {
  const accion = usarAccion();
  const credito = debe(c.tipo);
  const guardar = (saldo: number | null, listo: string, v?: Valores) => accion.mutate({ ruta: `/cuentas/${c.id}/saldo`, metodo: 'PUT', cuerpo: { saldo, ...(v && credito ? { credito: { limite: v.limite, dia_corte: v.dia_corte, dia_pago: v.dia_pago } } : {}) }, listo }, { onSuccess: cerrar });
  return (
    <Ventana titulo={`${credito ? 'Límite y saldo' : 'Saldo'} de ${c.nombre}`} cerrar={cerrar}>
      <Formulario boton={credito ? 'Guardar' : 'Guardar saldo'} cerrar={cerrar} ocupado={accion.isPending} inicial={{ moneda: c.moneda, favor: !credito && (c.saldo ?? 0) < 0 ? -1 : 1, monto: Math.abs(c.saldo ?? 0), limite: c.limite, dia_corte: c.dia_corte, dia_pago: c.dia_pago }}
        campos={[{ n: 'monto', e: credito ? 'Cuánto debe hoy en esta tarjeta' : 'Cuánto hay hoy en esta cuenta', t: 'monto', grande: true, opcional: true, ayuda: `En ${MONEDAS[c.moneda][0].toLowerCase()}. Escriba el que muestra su banco ahora: desde aquí se suma y se resta con cada movimiento.` },
          { n: 'favor', e: 'Ese monto es', t: 'segmento', op: credito ? [[1, 'Lo que debo'], [-1, 'Saldo a favor']] : [[1, 'Disponible'], [-1, 'Sobregiro']] },
          ...(credito ? [{ n: 'limite', e: 'Límite de crédito', t: 'monto', opcional: true, ayuda: 'El máximo que le da el banco. Con esto se calcula cuánto le queda.' }, { n: 'dia_corte', e: 'Día de corte', t: 'dia', opcional: true, media: true }, { n: 'dia_pago', e: 'Día de pago', t: 'dia', opcional: true, media: true }] satisfies Campo[] : [])]}
        extra={() => (c.saldo == null ? null : <button type="button" className="enlace" onClick={() => guardar(null, 'Ya no se lleva el saldo')}>Dejar de llevar el saldo</button>)}
        guardar={(v) => guardar(Number(v.monto) * Number(v.favor) * (credito ? -1 : 1) || 0, 'Saldo guardado', v)} />
    </Ventana>
  );
}
