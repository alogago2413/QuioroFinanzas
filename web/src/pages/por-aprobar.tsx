import { useState } from 'react';
import { Link } from 'react-router';
import { Check, Plus, Smartphone, Undo2, X } from 'lucide-react';
import { fechaLarga, hoy } from '../../../shared/fechas.ts';
import { MONEDAS, type Moneda } from '../../../shared/dinero.ts';
import { usar, usarAccion } from '../api.ts';
import { campoCobrado, cuerpoCobro, monedaCuenta, olvidarCobrado, usarMoneda } from '../cobro.ts';
import { SIN_ASIGNAR, camposDestino, cambioDestino, cuerpoDestino, usarDestinos, type Destino } from '../destino.ts';
import type { Categoria, CompraWallet, Cuenta, Tasa } from '../tipos.ts';
import { Carga, Dinero, Encabezado, esTarjeta, formasDePago, Formulario, IconoCategoria, opcionesMoneda, Pestanas, Vacio, Ventana } from '../ui/base.tsx';
import { EditorCuenta } from './editor-cuenta.tsx';

/** Prepara el registro de una tarjeta con lo que mandó Wallet: su nombre y, si venían, los últimos 4 dígitos. */
function tarjetaDe(texto: string): Partial<Cuenta> {
  const ultimos4 = /(?:^|\D)(\d{4})\D*$/.exec(texto)?.[1] ?? '';
  return { nombre: texto.replace(ultimos4, '').replace(/[\s•·*.()-]+$/, '').trim().slice(0, 60) || texto.slice(0, 60), ultimos4, alias_wallet: texto };
}

const minutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));
/** Otro intento por lo mismo hace poco: suele pasar cuando el banco rechaza el primero y se vuelve a acercar el teléfono. */
const otroIntento = (w: CompraWallet, lista: CompraWallet[]) => (w.hora ? lista.find((x) => x.id !== w.id && x.hora && x.tipo === w.tipo && x.monto === w.monto && x.moneda === w.moneda && x.comercio === w.comercio && x.fecha === w.fecha && Math.abs(minutos(x.hora) - minutos(w.hora)) <= 30) : undefined);

function Aprobar({ w, destinos, cerrar }: { w: CompraWallet; destinos: Destino[]; cerrar: () => void }) {
  const categorias = usar<Categoria[]>('/categorias');
  const cuentas = usar<Cuenta[]>('/cuentas');
  const tasas = usar<Tasa[]>('/tasas');
  const principal = usarMoneda();
  const accion = usarAccion();
  const [registrar, setRegistrar] = useState(false);
  const titulo = w.tipo === 'gasto' ? 'Aprobar compra' : 'Aprobar devolución';
  if (!categorias.data || !cuentas.data || !tasas.data) return <Ventana titulo={titulo} cerrar={cerrar}><Carga error={categorias.error ?? cuentas.error ?? tasas.error} /></Ventana>;
  if (registrar) return <EditorCuenta clase="tarjeta" inicial={tarjetaDe(w.tarjeta)} cerrar={() => setRegistrar(false)} />;
  const lista = cuentas.data;
  const reconocida = lista.find((c) => c.id === w.cuenta_id);
  const monedas = opcionesMoneda(tasas.data, principal, w.moneda);
  const porCambiar = !w.moneda_indicada || w.moneda !== monedaCuenta(lista, w.cuenta_id);
  return (
    <Ventana titulo={titulo} cerrar={cerrar}>
      <Formulario boton="Aprobar" cerrar={cerrar} ocupado={accion.isPending} alCambiar={(v, n) => cambioDestino(destinos, w.categoria_id)(olvidarCobrado(v, n), n)}
        cabeza={(v) => <><div className="cabeza" data-tono={w.tipo === 'gasto' ? 'sale' : 'entra'}><p className="cifra"><Dinero v={w.monto} m={v.moneda as Moneda} /></p><b>{w.comercio}</b><small>{fechaLarga(w.fecha)}{w.hora && `, ${w.hora}`}</small></div>
          <dl className="llego"><div><dt>Llegó de</dt><dd>{w.tarjeta || 'No la indicó'}</dd></div><div><dt>Llegó por</dt><dd>{w.monto_texto || 'Sin dato'}</dd></div><div><dt>Moneda</dt><dd>{w.moneda_indicada ? MONEDAS[w.moneda][0] : `No la indicó. Se tomó ${MONEDAS[w.moneda][0].toLowerCase()}`}</dd></div></dl>
          {w.tarjeta && !reconocida && <div className="llego-nueva"><span>No reconozco esa tarjeta. Escoja abajo cuál es, o regístrela.</span><button type="button" className="boton chico" onClick={() => setRegistrar(true)}><Plus size={14} aria-hidden />Registrar tarjeta</button></div>}</>}
        inicial={{ tipo: w.tipo, comercio: w.comercio, monto: w.monto, moneda: w.moneda, cobrado: 0, cuenta_id: w.cuenta_id, recordar_tarjeta: true, nota: '', recordar: true, ...SIN_ASIGNAR }}
        campos={[
          { n: 'cuenta_id', e: w.tipo === 'gasto' ? 'Pagado con' : 'Volvió a', t: 'lista', opcional: true, op: formasDePago(lista, w.cuenta_id) },
          { n: 'recordar_tarjeta', e: 'Es la misma tarjeta siempre', t: 'si', ayuda: `Lo que llegue como “${w.tarjeta}” se reconocerá solo.`, si: (v) => Boolean(w.tarjeta) && v.cuenta_id !== w.cuenta_id && esTarjeta(lista.find((c) => c.id === v.cuenta_id)?.tipo ?? '') },
          { n: 'moneda', e: 'Moneda de la compra', t: 'lista', op: monedas, mas: !porCambiar, si: () => monedas.length > 1, ayuda: 'Corríjala si no coincide con lo que pagó.' },
          campoCobrado(lista, tasas.data),
          ...camposDestino(destinos, categorias.data),
          { n: 'recordar', e: 'Recordar este comercio', t: 'si', ayuda: 'La próxima vez, al escoger un presupuesto se propone la línea de esta categoría.', si: (v) => w.tipo === 'gasto' && (v.presupuesto !== 'no' || Boolean(v.categoria_id)) },
          { n: 'comercio', e: 'Cambiar el nombre del comercio', t: 'texto', mas: true }, { n: 'nota', e: 'Nota', t: 'nota', opcional: true, mas: true }]}
        guardar={(v) => accion.mutate({ ruta: `/wallet/${w.id}/aprobar`, listo: 'Compra aprobada', cuerpo: { comercio: v.comercio, cuenta_id: v.cuenta_id, moneda: v.moneda, cobrado: cuerpoCobro(v, lista).cobrado, nota: v.nota, recordar: Boolean(v.recordar), recordar_tarjeta: Boolean(v.recordar_tarjeta) && v.cuenta_id !== w.cuenta_id && esTarjeta(lista.find((c) => c.id === v.cuenta_id)?.tipo ?? ''), ...cuerpoDestino(v) } }, { onSuccess: cerrar })} />
    </Ventana>
  );
}

/** Lo que mandó Apple Wallet y espera una decisión, en su propia página. */
export default function ComprasWallet() {
  const [estado, setEstado] = useState<'pendiente' | 'rechazada'>('pendiente');
  const [abrir, setAbrir] = useState<number | null>(null);
  const pendientes = usar<CompraWallet[]>('/wallet?estado=pendiente');
  const rechazadas = usar<CompraWallet[]>('/wallet?estado=rechazada', estado === 'rechazada');
  const destinos = usarDestinos();
  const categorias = usar<Categoria[]>('/categorias');
  const cuentas = usar<Cuenta[]>('/cuentas');
  const accion = usarAccion();
  const { data, error } = estado === 'pendiente' ? pendientes : rechazadas;
  const totales = [...Map.groupBy(pendientes.data ?? [], (w) => w.moneda)].map(([m, l]): [Moneda, number] => [m, l.reduce((t, w) => t + (w.tipo === 'gasto' ? w.monto : -w.monto), 0)]);
  const abierta = pendientes.data?.find((w) => w.id === abrir);
  const cuantas = pendientes.data?.length ?? 0;
  return (
    <>
      <Encabezado titulo="Compras de Wallet" bajada="Lo que pagó con el iPhone. No cuenta en nada hasta que usted lo apruebe."><Link className="boton" to="/iphone"><Smartphone size={16} aria-hidden />Conexión con el iPhone</Link></Encabezado>
      {cuantas > 0 && <div className="kpis"><div data-tono="heroe"><span className="rot">Por aprobar</span><span className="valor">{totales.map(([m, t], i) => <span key={m}>{i > 0 && ' + '}<Dinero v={t} m={m} /></span>)}</span><small>{cuantas} {cuantas === 1 ? 'compra' : 'compras'}</small></div></div>}
      <div className="barra-filtros"><Pestanas etiqueta="Mostrar" valor={estado} cambiar={setEstado} opciones={[['pendiente', cuantas ? `Por aprobar (${cuantas})` : 'Por aprobar'], ['rechazada', 'Rechazadas']]} /></div>
      {!data || !destinos.data ? <Carga error={error ?? destinos.error} /> : (
        <section className="panel tablero">
          {data.length === 0 && (estado === 'rechazada' ? <Vacio titulo="No hay compras rechazadas">Las que rechace quedan aquí, por si fue un error.</Vacio> : <Vacio titulo="No hay compras por aprobar" accion={<Link className="boton" to="/movimientos">Ver movimientos</Link>}>Lo que pague con Apple Wallet aparece aquí.</Vacio>)}
          {[...Map.groupBy(data, (w) => w.fecha)].map(([fecha, lista]) => (
            <section key={fecha}><div className="mov-dia"><h3>{fecha === hoy() ? 'Hoy' : fechaLarga(fecha)}</h3></div>
              <ul className="compras">{lista.map((w) => (
                <li key={w.id}><IconoCategoria c={categorias.data?.find((c) => c.id === w.categoria_id)} />
                  <span className="crece"><b>{w.comercio}</b><small>{[w.tipo === 'ingreso' && 'Devolución', w.hora, cuentas.data?.find((c) => c.id === w.cuenta_id)?.nombre ?? w.tarjeta].filter(Boolean).join(', ')}</small>{estado === 'pendiente' && (w.tarjeta && !w.cuenta_id || !w.moneda_indicada) && <small className="revisar">{[w.tarjeta && !w.cuenta_id && 'Tarjeta sin reconocer', !w.moneda_indicada && 'Revise la moneda'].filter(Boolean).join('. ')}</small>}{estado === 'pendiente' && otroIntento(w, lista) && <small className="revisar">Hay otra igual a las {otroIntento(w, lista)!.hora}. Si el banco rechazó un intento, rechácelo aquí también.</small>}</span>
                  <b><Dinero v={w.tipo === 'gasto' ? -w.monto : w.monto} m={w.moneda} signo tono={w.tipo === 'ingreso' ? 'positivo' : undefined} /></b>
                  <span className="acciones">{estado === 'rechazada'
                    ? <button type="button" className="boton chico" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: `/wallet/${w.id}/recuperar`, listo: 'Vuelve a estar por aprobar' })}><Undo2 size={15} aria-hidden />Recuperar</button>
                    : <><button type="button" className="boton chico" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: `/wallet/${w.id}/rechazar`, listo: 'Compra rechazada' })}><X size={15} aria-hidden />Rechazar</button><button type="button" className="boton primario chico" onClick={() => setAbrir(w.id)}><Check size={15} aria-hidden />Aprobar</button></>}</span></li>
              ))}</ul></section>))}
        </section>
      )}
      {abierta && destinos.data && <Aprobar w={abierta} destinos={destinos.data} cerrar={() => setAbrir(null)} />}
    </>
  );
}
