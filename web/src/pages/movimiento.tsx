import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeftRight, ChevronLeft, Pencil, Trash2 } from 'lucide-react';
import type { Moneda } from '../../../shared/dinero.ts';
import { fechaLarga, nombreMes } from '../../../shared/fechas.ts';
import { usar, usarAccion } from '../api.ts';
import type { Categoria, Cuenta, Movimiento as Mov } from '../tipos.ts';
import { Carga, Confirmar, Dinero, Encabezado, IconoCategoria, esTarjeta } from '../ui/base.tsx';
import { FormularioMovimiento } from './movimiento-editor.tsx';

interface Datos {
  movimiento: Mov; partida: { id: number; nombre: string; mes: string } | null; lista: { id: number; nombre: string } | null;
  otras: { id: number; fecha: string; monto: number; moneda: Moneda; monto_crc: number }[]; historial: { veces: number; total: number } | null;
}
const ORIGEN = { manual: 'Anotado a mano', atajo: 'Llegó desde Apple Wallet', presupuesto: 'Registrado desde el presupuesto', importado: 'Importado de ControlMensual' } as const;

/** Todo lo que se sabe de un movimiento, en su propia página. Se edita ahí mismo. */
export default function Movimiento() {
  const { id } = useParams();
  const navegar = useNavigate();
  const { data, error } = usar<Datos>(`/movimientos/${id}`);
  const categorias = usar<Categoria[]>('/categorias');
  const cuentas = usar<Cuenta[]>('/cuentas');
  const accion = usarAccion();
  const [editar, setEditar] = useState(false);
  const [borrar, setBorrar] = useState(false);
  const volver = <button type="button" className="volver sin-estilo" onClick={() => (window.history.length > 1 ? navegar(-1) : navegar('/movimientos'))}><ChevronLeft size={16} aria-hidden />Volver</button>;
  if (!data) return <>{volver}<Carga error={error} /></>;
  const { movimiento: m, partida, lista, otras, historial } = data;
  const c = categorias.data?.find((x) => x.id === m.categoria_id);
  const cuenta = (x: number | null) => { const y = x ? cuentas.data?.find((z) => z.id === x) : null; return y ? <Link to={`/${esTarjeta(y.tipo) ? 'tarjetas' : 'cuentas'}/${y.id}?mes=${m.fecha.slice(0, 7)}`}>{y.nombre}</Link> : 'Sin indicar'; };
  const titulo = m.comercio || { gasto: 'Gasto sin descripción', ingreso: 'Ingreso sin descripción', transferencia: 'Transferencia' }[m.tipo];
  return (
    <>
      {volver}
      <Encabezado titulo={titulo} bajada={`${fechaLarga(m.fecha)}${m.hora ? `, ${m.hora}` : ''}`} antes={m.tipo === 'transferencia' ? <span className="ficha" data-color={0} aria-hidden><ArrowLeftRight size={17} /></span> : <IconoCategoria c={c} />}>
        <button type="button" className="boton texto-peligro" onClick={() => setBorrar(true)}><Trash2 size={15} aria-hidden />Borrar</button>
        {!editar && <button type="button" className="boton primario" onClick={() => setEditar(true)}><Pencil size={15} aria-hidden />Editar</button>}
      </Encabezado>
      <div className="dos">
        {editar ? <section className="panel"><h2>Editar movimiento</h2><FormularioMovimiento mov={m} cerrar={() => setEditar(false)} /></section> : (
          <section className="panel">
            <p className="cifra"><Dinero v={m.tipo === 'gasto' ? -m.monto : m.monto} m={m.moneda} signo={m.tipo !== 'transferencia'} tono={m.tipo === 'ingreso' ? 'positivo' : undefined} /></p>
            <dl className="datos">
              {m.moneda !== 'CRC' && <div><dt>En colones</dt><dd>{m.monto_crc ? <Dinero v={m.monto_crc} /> : 'Falta tipo de cambio'}</dd></div>}
              {m.monto_cuenta != null && <div><dt>{m.tipo === 'ingreso' ? 'Entró a la cuenta' : 'Le cobraron'}</dt><dd><Dinero v={m.monto_cuenta} m={cuentas.data?.find((x) => x.id === m.cuenta_id)?.moneda} /></dd></div>}
              {m.monto_destino != null && <div><dt>Entró a la otra cuenta</dt><dd><Dinero v={m.monto_destino} m={cuentas.data?.find((x) => x.id === m.cuenta_destino_id)?.moneda} /></dd></div>}
              {m.tipo === 'gasto' && <div><dt>Categoría</dt><dd>{c ? <Link to={`/movimientos?mes=${m.fecha.slice(0, 7)}&categoria=${c.id}&todo=1`}>{c.nombre}</Link> : 'Sin categoría'}</dd></div>}
              {m.tipo === 'transferencia' ? <><div><dt>Sale de</dt><dd>{cuenta(m.cuenta_id)}</dd></div><div><dt>Entra a</dt><dd>{cuenta(m.cuenta_destino_id)}</dd></div></> : <div><dt>{m.tipo === 'gasto' ? 'Pagado con' : 'Entró a'}</dt><dd>{cuenta(m.cuenta_id)}</dd></div>}
              {m.tipo !== 'transferencia' && <div><dt>Presupuesto</dt><dd>{partida ? <Link to={`/plan/${partida.mes}/${partida.id}`}>{partida.nombre}, {nombreMes(partida.mes)}</Link> : m.en_presupuesto ? `Gasto o ingreso extra de ${nombreMes(m.mes)}` : 'En ninguno, solo lleva el control'}</dd></div>}
              {lista && <div><dt>Lista de compras</dt><dd><Link to={`/listas/${lista.id}`}>{lista.nombre}</Link></dd></div>}
              <div><dt>Origen</dt><dd>{ORIGEN[m.origen]}</dd></div>
              {m.nota && <div><dt>Nota</dt><dd>{m.nota}</dd></div>}
            </dl>
          </section>
        )}
        {historial && m.tipo === 'gasto' && (
          <section className="panel"><h2>Sus compras en {m.comercio}</h2>
            <dl className="datos"><div><dt>Total</dt><dd><Dinero v={historial.total} /></dd></div><div><dt>Veces</dt><dd>{historial.veces.toLocaleString('es-CR')}</dd></div><div><dt>Promedio</dt><dd><Dinero v={Math.round(historial.total / Math.max(historial.veces, 1) / 100) * 100} /></dd></div></dl>
            {otras.length > 0 && <><h3>Otras veces</h3><ul className="lista">{otras.map((o) => <li key={o.id}><Link className="crece sin-estilo" to={`/movimientos/${o.id}`}><b>{fechaLarga(o.fecha)}</b></Link><Dinero v={o.monto} m={o.moneda} /></li>)}</ul></>}
          </section>
        )}
      </div>
      {borrar && <Confirmar titulo="Borrar movimiento" boton="Borrar" cerrar={() => setBorrar(false)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/movimientos/${m.id}`, metodo: 'DELETE', listo: 'Movimiento borrado' }, { onSuccess: () => navegar('/movimientos') })}><p>Se borrará “{titulo}”. No se puede deshacer.</p></Confirmar>}
    </>
  );
}
