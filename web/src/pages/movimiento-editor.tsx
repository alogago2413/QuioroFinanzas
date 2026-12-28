import { ArrowDown, ArrowDownLeft, ArrowLeftRight, ArrowUpDown, ArrowUpRight } from 'lucide-react';
import { formatoDinero, type Moneda } from '../../../shared/dinero.ts';
import { hoy } from '../../../shared/fechas.ts';
import { usar, usarAccion } from '../api.ts';
import { SIN_ASIGNAR, camposDestino, cambioDestino, cuerpoDestino, destinoInicial, usarDestinos } from '../destino.ts';
import type { Categoria, Cuenta, Movimiento, Perfil, Tasa } from '../tipos.ts';
import { campoCobrado, campoRecibido, cuerpoCobro, monedaCuenta, olvidarCobrado } from '../cobro.ts';
import { CampoMonto, Carga, efectivoDe, formasDePago, Formulario, ListaOpciones, opcionesMoneda, Ventana, type Valores } from '../ui/base.tsx';

const TIPOS = [['gasto', 'Gasto', ArrowUpRight], ['ingreso', 'Ingreso', ArrowDownLeft], ['transferencia', 'Transferencia', ArrowLeftRight]] as const;
const TONO: Record<string, string> = { gasto: 'sale', ingreso: 'entra', transferencia: 'info' };
const BOTON: Record<string, string> = { gasto: 'Anotar gasto', ingreso: 'Anotar ingreso', transferencia: 'Transferir' };

/** Anotar uno nuevo, en ventana. Si ya viene con tipo, como al pagar una tarjeta, no se pregunta. */
export function EditorMovimiento({ cerrar, inicial, titulo }: { cerrar: () => void; inicial?: Partial<Movimiento>; titulo?: string }) {
  return <Ventana titulo={titulo ?? 'Anotar movimiento'} cerrar={cerrar}><FormularioMovimiento cerrar={cerrar} inicial={inicial} /></Ventana>;
}

/** De una cuenta a otra, con lo que hay en cada una. */
function Traslado({ v, poner, cuentas, id }: { v: Valores; poner: (n: string, x: unknown) => void; cuentas: Cuenta[]; id: string }) {
  const lado = (n: 'cuenta_id' | 'cuenta_destino_id', e: string) => {
    const otra = v[n === 'cuenta_id' ? 'cuenta_destino_id' : 'cuenta_id'];
    const c = cuentas.find((x) => x.id === v[n]);
    const saldo = c?.saldo == null ? '' : c.tipo === 'credito' ? (c.saldo < 0 ? `Debe ${formatoDinero(-c.saldo, c.moneda)}` : 'No debe nada') : `Tiene ${formatoDinero(c.saldo, c.moneda)}`;
    return (
      <div><label htmlFor={`${id}-${n}`}>{e}</label>
        <select id={`${id}-${n}`} required value={String(v[n] ?? '')} onChange={(x) => poner(n, x.target.value ? Number(x.target.value) : null)}>
          <ListaOpciones op={formasDePago(cuentas, v[n] as number, 'Escoja una').filter(([k]) => k === '' || k !== otra)} /></select>
        {saldo && <small>{saldo}</small>}</div>
    );
  };
  return (
    <div className="traslado">
      {lado('cuenta_id', 'Sale de')}
      <button type="button" className="icono" aria-label="Invertir las cuentas" title="Invertir" onClick={() => { const a = v.cuenta_id; poner('cuenta_id', v.cuenta_destino_id); poner('cuenta_destino_id', a); }}>{v.cuenta_id || v.cuenta_destino_id ? <ArrowUpDown size={18} /> : <ArrowDown size={18} />}</button>
      {lado('cuenta_destino_id', 'Entra a')}
    </div>
  );
}

export function FormularioMovimiento({ mov, cerrar, inicial }: { mov?: Movimiento; cerrar: () => void; inicial?: Partial<Movimiento> }) {
  const categorias = usar<Categoria[]>('/categorias');
  const cuentas = usar<Cuenta[]>('/cuentas');
  const destinos = usarDestinos(mov?.en_presupuesto ? mov.mes : null);
  const tasas = usar<Tasa[]>('/tasas');
  const accion = usarAccion();
  // Se espera al perfil: el formulario toma su moneda al abrirse y ya no la cambia.
  const perfil = usar<Perfil>('/perfil');
  if (!categorias.data || !cuentas.data || !destinos.data || !tasas.data || !perfil.data) return <Carga error={categorias.error ?? cuentas.error ?? destinos.error ?? tasas.error ?? perfil.error} />;
  const principal = perfil.data.moneda;
  const d = destinos.data;
  const delPlan = mov?.origen === 'presupuesto'; // nació al pagar una línea: su lugar no se cambia aquí
  const efectivo = efectivoDe(cuentas.data);
  const base = mov ?? { tipo: 'gasto' as const, fecha: hoy(), hora: '', monto: 0, moneda: principal, monto_cuenta: null, monto_destino: null, monto_crc: 0, cuenta_id: inicial?.tipo === 'transferencia' ? null : efectivo, cuenta_destino_id: null, categoria_id: null, partida_id: null, comercio: '', nota: '', en_presupuesto: 1, ...inicial };
  const monedas = opcionesMoneda(tasas.data, principal, base.moneda, perfil.data.colones);
  const formas = formasDePago(cuentas.data, base.cuenta_id);
  const comun = (v: Valores) => v.tipo !== 'transferencia';
  /** Lo que pasó por esa cuenta, en su moneda. */
  const enCuenta = (propio: number | null, id: number | null) => (!mov || monedaCuenta(cuentas.data!, id) === base.moneda ? 0 : propio ?? (monedaCuenta(cuentas.data!, id) === 'CRC' ? base.monto_crc : 0));
  const cambiar = (antes: Valores, n: string): Valores => {
    let v = olvidarCobrado(antes, n);
    // Una transferencia va en la moneda de la cuenta de la que sale.
    if (v.tipo === 'transferencia' && (n === 'cuenta_id' || n === 'tipo')) v = { ...v, moneda: monedaCuenta(cuentas.data!, v.cuenta_id) };
    if (n !== 'tipo') return cambioDestino(d)(v, n);
    const x = { ...cambioDestino(d)(v, n), categoria_id: v.tipo === 'gasto' ? v.categoria_id : null };
    // El efectivo se propone para gastos e ingresos; en una transferencia las dos cuentas se escogen.
    if (v.tipo === 'transferencia') return { ...x, cuenta_id: v.cuenta_id === efectivo ? null : v.cuenta_id };
    return { ...x, moneda: principal, cuenta_id: v.cuenta_id ?? efectivo, cuenta_destino_id: null };
  };
  return (
    <Formulario boton={mov ? 'Guardar cambios' : (v) => BOTON[v.tipo as string]!} cerrar={cerrar} ocupado={accion.isPending} alCambiar={cambiar}
      inicial={{ ...base, cobrado: enCuenta(base.monto_cuenta, base.cuenta_id), recibido: enCuenta(base.monto_destino, base.cuenta_destino_id), ...(mov ? destinoInicial(d, mov) : SIN_ASIGNAR), recordar: !mov || Boolean(mov.comercio && !mov.categoria_id) }}
      cabeza={(v, poner, id) => (
        <div className="cabeza" data-tono={TONO[v.tipo as string]}>
          {!inicial?.tipo && <div className="pestanas llena" role="group" aria-label="Tipo de movimiento">{TIPOS.map(([k, t, I]) => <button key={k} type="button" aria-pressed={v.tipo === k} onClick={() => poner('tipo', k)}><I size={15} aria-hidden />{t}</button>)}</div>}
          <label className="oculto" htmlFor={`${id}-monto`}>Monto</label>
          <div className="cabeza-monto"><CampoMonto id={`${id}-monto`} valor={v.monto as number} cambiar={(m) => poner('monto', m)} moneda={v.moneda as Moneda} requerido enfocar={!mov} />
          {comun(v) && monedas.length > 1 && <select aria-label="Moneda" value={v.moneda as string} onChange={(e) => poner('moneda', e.target.value)}>{monedas.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>}</div>
        </div>
      )}
      campos={[
        { n: 'traslado', e: 'Cuentas', t: 'propio', si: (v) => !comun(v), ver: (v, poner, id) => <Traslado v={v} poner={poner} cuentas={cuentas.data} id={id} /> },
        { n: 'comercio', e: 'En qué gastó', t: 'texto', opcional: true, si: (v) => v.tipo === 'gasto' },
        { n: 'comercio', e: 'De dónde viene', t: 'texto', opcional: true, si: (v) => v.tipo === 'ingreso' },
        { n: 'cuenta_id', e: 'Pagado con', t: 'lista', opcional: true, media: true, op: formas, si: (v) => v.tipo === 'gasto' },
        { n: 'cuenta_id', e: 'Entró a', t: 'lista', opcional: true, media: true, op: formas, si: (v) => v.tipo === 'ingreso' },
        { n: 'fecha', e: 'Fecha', t: 'fecha', media: true },
        campoCobrado(cuentas.data, tasas.data), campoRecibido(cuentas.data, tasas.data),
        { n: 'comercio', e: 'Motivo', t: 'texto', opcional: true, media: true, si: (v) => !comun(v) },
        ...camposDestino(d, categorias.data, (v) => comun(v) && !delPlan),
        { n: 'recordar', e: 'Recordar este comercio', t: 'si', ayuda: 'La próxima vez, al escoger un presupuesto se propone la línea de esta categoría.', si: (v) => v.tipo === 'gasto' && Boolean(v.comercio) && (v.presupuesto !== 'no' || Boolean(v.categoria_id)) },
        { n: 'hora', e: 'Hora', t: 'hora', opcional: true, mas: true },
        { n: 'nota', e: 'Nota', t: 'nota', opcional: true, mas: true },
      ]}
      guardar={(v) => {
        const { tipo, fecha, hora, monto, moneda, cuenta_id, cuenta_destino_id, comercio, nota } = v;
        accion.mutate({
          ruta: mov ? `/movimientos/${mov.id}` : '/movimientos', metodo: mov ? 'PUT' : 'POST', listo: mov ? 'Cambios guardados' : { gasto: 'Gasto anotado', ingreso: 'Ingreso anotado', transferencia: 'Transferencia anotada' }[tipo as string],
          cuerpo: { tipo, fecha, hora, monto, moneda, cuenta_id, cuenta_destino_id, comercio, nota, ...cuerpoCobro(v, cuentas.data!), ...(delPlan ? { presupuesto: mov.mes, en_presupuesto: Boolean(mov.en_presupuesto), partida_id: mov.partida_id, categoria_id: mov.categoria_id } : v.tipo === 'transferencia' ? { en_presupuesto: false } : cuerpoDestino(v)), recordar: Boolean(v.recordar && v.tipo === 'gasto') },
        }, { onSuccess: cerrar });
      }}
    />
  );
}
