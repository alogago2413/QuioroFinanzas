import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { ArrowLeftRight, ChevronRight, Inbox, Plus, Search, Smartphone, Trash2 } from 'lucide-react';
import { fechaLarga, hoy, nombreMes } from '../../../shared/fechas.ts';
import { pedir, usar, usarAccion } from '../api.ts';
import { avisar } from '../ui/avisos.ts';
import type { Categoria, Cuenta, Movimiento } from '../tipos.ts';
import { Acciones, Carga, Confirmar, Dinero, Encabezado, IconoCategoria, MesNav, opcionesCategoria, Pestanas, Vacio, formasDePago, ListaOpciones } from '../ui/base.tsx';
import { GastoDiario } from '../ui/graficos.tsx';
import { EditorMovimiento } from './movimiento-editor.tsx';
import { BorrarMovimiento, EditarMovimiento } from './plan-lineas.tsx';

export interface Pagina { filas: Movimiento[]; cantidad: number; gasto: number; ingreso: number; aparte: number; por_dia: { fecha: string; gasto: number }[]; pagina: number; paginas: number }
type Vista = '' | 'gasto' | 'ingreso' | 'transferencia';

/** Lista de movimientos agrupada por día. La usan esta página, el resumen y el detalle de cada cuenta. */
export function TablaMovimientos({ filas, marcados, marcar, vacio = 'No hay movimientos con esos filtros', aparte }: { filas: Movimiento[]; marcados?: Set<number>; marcar?: (id: number) => void; vacio?: string; aparte?: boolean }) {
  const categorias = usar<Categoria[]>('/categorias');
  const cuentas = usar<Cuenta[]>('/cuentas');
  const accion = usarAccion();
  const [editar, setEditar] = useState<number | null>(null);
  const [borrar, setBorrar] = useState<Movimiento | null>(null);
  const cat = new Map(categorias.data?.map((c) => [c.id, c]));
  const nombreCuenta = (id: number | null) => (id ? cuentas.data?.find((c) => c.id === id)?.nombre : undefined);
  const clasificar = (m: Movimiento, valor: string) => valor && accion.mutate({ ruta: '/movimientos/clasificar', cuerpo: { ids: [m.id], categoria_id: Number(valor) }, listo: `${m.comercio || 'Movimiento'}: categoría guardada` });
  if (!filas.length) return <Vacio titulo={vacio} />;
  return (
    <>
      <div className="mov-cab" aria-hidden><span /><span>Descripción</span><span>Categoría</span><span>Pagado con</span><span>Monto</span><span /></div>
      {[...Map.groupBy(filas, (m) => m.fecha)].map(([fecha, lista]) => {
        const gasto = lista.reduce((t, m) => t + (m.tipo === 'gasto' ? m.monto_crc : 0), 0);
        return (
          <section key={fecha}>
            <div className="mov-dia"><h3>{fecha === hoy() ? 'Hoy' : fechaLarga(fecha)}</h3>{gasto > 0 && <span>Gastó <Dinero v={gasto} /></span>}</div>
            <ul className="movs">{lista.map((m) => {
              const c = m.categoria_id ? cat.get(m.categoria_id) : null;
              const cuenta = m.tipo === 'transferencia' ? [nombreCuenta(m.cuenta_id), nombreCuenta(m.cuenta_destino_id)].filter(Boolean).join(' → ') : nombreCuenta(m.cuenta_id);
              const tipo = m.tipo === 'ingreso' ? 'Ingreso' : m.tipo === 'transferencia' ? 'Transferencia' : null;
              return (
                <li key={m.id} className="mov">
                  {marcar ? <input type="checkbox" aria-label={`Marcar ${m.comercio}`} checked={marcados?.has(m.id) ?? false} onChange={() => marcar(m.id)} /> : <span className="solo-escritorio" />}
                  <Link className="mov-que sin-estilo" to={`/movimientos/${m.id}`}>
                    {m.tipo === 'transferencia' ? <span className="ficha" data-color={0} aria-hidden><ArrowLeftRight size={16} /></span> : <IconoCategoria c={c} />}
                    <span><b>{m.comercio || (m.tipo === 'transferencia' ? 'Transferencia' : 'Sin descripción')}</b>
                      <small><span className="mov-movil">{[tipo ?? c?.nombre ?? 'Sin categoría', cuenta].filter(Boolean).join(', ')}{(m.hora || m.nota || m.origen === 'atajo') && ' '}</span>{m.origen === 'atajo' && <><Smartphone size={12} aria-label="Llegó desde Wallet" />{'\u00a0'}</>}{[m.hora, m.nota].filter(Boolean).join(', ')}</small></span>
                  </Link>
                  <span className="mov-cat">{tipo ? <span className="suave">{tipo}</span> : <select className="discreto" data-falta={!m.categoria_id || undefined} aria-label={`Categoría de ${m.comercio}`} value={m.categoria_id ?? ''} disabled={accion.isPending} onChange={(e) => clasificar(m, e.target.value)}>{opcionesCategoria(categorias.data, m.categoria_id).filter(([k]) => k !== '' || !m.categoria_id).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>}</span>
                  <span className="mov-cuenta">{cuenta ?? ''}</span>
                  <span className="derecha"><Dinero v={m.tipo === 'gasto' ? -m.monto : m.monto} m={m.moneda} signo={m.tipo !== 'transferencia'} tono={m.tipo === 'ingreso' ? 'positivo' : undefined} />{m.moneda !== 'CRC' ? <small>{m.monto_crc ? <Dinero v={m.monto_crc} /> : 'Falta tipo de cambio'}</small> : !aparte && !m.en_presupuesto && m.tipo !== 'transferencia' && <small title="No suma en el presupuesto del mes">Aparte</small>}</span>
                  <Acciones iconos nombre={m.comercio || 'movimiento'} editar={() => setEditar(m.id)} borrar={() => setBorrar(m)} /><ChevronRight size={16} className="solo-movil flecha" aria-hidden />
                </li>
              );
            })}</ul>
          </section>
        );
      })}
      {editar && <EditarMovimiento id={editar} cerrar={() => setEditar(null)} />}
      {borrar && <BorrarMovimiento m={{ ...borrar, nombre: borrar.comercio }} cerrar={() => setBorrar(null)} />}
    </>
  );
}

export default function Movimientos() {
  const [q, setQ] = useSearchParams();
  const [buscar, setBuscar] = useState(q.get('buscar') ?? '');
  const [nuevo, setNuevo] = useState(false);
  const [marcados, setMarcados] = useState<Set<number>>(new Set());
  const [eligiendo, setEligiendo] = useState(false); // en el celular las casillas salen solo al pedirlas
  const [trayendo, setTrayendo] = useState(false);
  const [borrar, setBorrar] = useState(false);
  // Desde una cuenta, una tarjeta o una categoría se llega a la lista completa; por sí sola, muestra lo que no está en un presupuesto.
  const todo = Boolean(q.get('todo'));
  const porAprobar = usar<{ por_aprobar: number }>('/pendientes').data?.por_aprobar ?? 0;
  const actual = hoy().slice(0, 7);
  const mes = q.get('mes') ?? actual;
  const poner = (cambios: Record<string, string>) => setQ((a) => { const n = new URLSearchParams(a); for (const [k, v] of Object.entries(cambios)) { if (v) n.set(k, v); else n.delete(k); } if (!('pagina' in cambios)) n.delete('pagina'); return n; }, { replace: true });
  useEffect(() => { const t = setTimeout(() => { if (buscar !== (q.get('buscar') ?? '')) poner({ buscar }); }, 300); return () => clearTimeout(t); });
  useEffect(() => setMarcados(new Set()), [q]);
  const consulta = new URLSearchParams(q);
  consulta.delete('todo');
  if (!todo) consulta.set('aparte', '1');
  if (mes === 'todos') consulta.delete('mes'); else consulta.set('mes', mes);
  const { data, error } = usar<Pagina>(`/movimientos?${consulta}`);
  const categorias = usar<Categoria[]>('/categorias');
  const cuentas = usar<Cuenta[]>('/cuentas');
  const accion = usarAccion();
  const marcar = (id: number) => setMarcados((a) => { const n = new Set(a); if (!n.delete(id)) n.add(id); return n; });
  const soltar = () => { setMarcados(new Set()); setEligiendo(false); };
  const ids = [...marcados];
  const cuantos = `${ids.length} ${ids.length === 1 ? 'movimiento' : 'movimientos'}`;
  const clasificar = (categoria_id: number) => categoria_id && accion.mutate({ ruta: '/movimientos/clasificar', cuerpo: { ids, categoria_id }, listo: `Categoría cambiada en ${cuantos}` }, { onSuccess: soltar });
  const pagarCon = (cuenta_id: number) => cuenta_id && accion.mutate({ ruta: '/movimientos/cuenta', cuerpo: { ids, cuenta_id } }, { onSuccess: (r) => { avisar(`Forma de pago cambiada en ${r.cambiados}${Number(r.cambiados) < ids.length ? '. Las transferencias quedaron igual' : ''}`); soltar(); } });
  const pagina = data?.filas.map((f) => f.id) ?? [];
  const todos = pagina.length > 0 && pagina.every((id) => marcados.has(id));
  // En la lista puede haber más páginas: se piden solo los números de todos los que cumplen los filtros.
  const marcarLista = async () => { setTrayendo(true); try { setMarcados(new Set(await pedir<number[]>(`/movimientos/ids?${consulta}`))); } catch (e) { avisar((e as Error).message, 'error'); } finally { setTrayendo(false); } };
  const elegidos = data?.filas.filter((f) => marcados.has(f.id)) ?? [];
  const vista = (q.get('tipo') ?? '') as Vista;
  const hayFiltro = ['buscar', 'cuenta', 'categoria', 'tipo', 'origen', 'tarjetas', 'todo'].some((k) => q.get(k));
  if (q.get('aprobar')) return <Navigate to="/por-aprobar" replace />; // enlaces guardados de antes
  return (
    <>
      <Encabezado titulo="Movimientos" bajada={todo ? 'Todo, también lo que está en un presupuesto' : 'Lo que lleva aparte, sin cargarlo a un presupuesto'}>
        {mes === 'todos' ? <button type="button" className="boton" onClick={() => poner({ mes: actual })}>Ver por mes</button> : <><MesNav mes={mes} ir={(m) => poner({ mes: m })} hasta={actual} /><button type="button" className="boton" onClick={() => poner({ mes: 'todos' })}>Todos los meses</button></>}
        <button type="button" className="boton primario solo-escritorio" onClick={() => setNuevo(true)}><Plus size={17} aria-hidden />Anotar</button>
      </Encabezado>
      {porAprobar > 0 && <Link to="/por-aprobar" className="tira"><Inbox size={18} aria-hidden /><span><b>{porAprobar} {porAprobar === 1 ? 'compra' : 'compras'} de Wallet por aprobar.</b> Todavía no {porAprobar === 1 ? 'aparece' : 'aparecen'} aquí.</span></Link>}
      {data && (
        <div className="kpis">
          <div data-tono="entra"><span className="rot">Entró</span><span className="valor"><Dinero v={data.ingreso} /></span><small>{mes === 'todos' ? 'En todos los meses' : nombreMes(mes)}</small></div>
          <div data-tono="sale"><span className="rot">Salió</span><span className="valor"><Dinero v={data.gasto} /></span><small>{data.aparte > 0 ? <>Más <Dinero v={data.aparte} /> que no suman en el presupuesto</> : ''}</small></div>
          <div data-tono="info"><span className="rot">Diferencia</span><span className="valor"><Dinero v={data.ingreso - data.gasto} signo tono={data.ingreso < data.gasto ? 'negativo' : undefined} /></span><small>{data.cantidad.toLocaleString('es-CR')} movimientos</small></div>
        </div>
      )}
      {data && data.por_dia.length > 0 && <section className="panel solo-escritorio"><h2>Gasto por día</h2><GastoDiario mes={mes} datos={data.por_dia} /></section>}
      <div className="barra-filtros">
        <Pestanas<Vista> etiqueta="Mostrar" valor={vista} cambiar={(v) => poner({ tipo: v })} opciones={[['', 'Todos'], ['gasto', 'Gastos'], ['ingreso', 'Ingresos'], ['transferencia', 'Transferencias']]} />
        {hayFiltro && <button type="button" className="enlace" onClick={() => { setBuscar(''); poner({ buscar: '', cuenta: '', categoria: '', tipo: '', origen: '', tarjetas: '', todo: '' }); }}>Quitar filtros</button>}
      </div>
        <div className="filtros">
          <label className="buscar"><Search size={16} aria-hidden /><input type="search" placeholder="Buscar comercio o nota" aria-label="Buscar comercio o nota" value={buscar} onChange={(e) => setBuscar(e.target.value)} /></label>
          <select aria-label="Origen" value={q.get('origen') ?? ''} onChange={(e) => poner({ origen: e.target.value })}><option value="">De Wallet y manuales</option><option value="atajo">Solo de Apple Wallet</option><option value="manual">Solo manuales</option>{todo && <option value="presupuesto">Pagados desde el presupuesto</option>}</select>
          <select aria-label="Pagado con" value={q.get('cuenta') ?? ''} onChange={(e) => poner({ cuenta: e.target.value })}><option value="">Todas las formas de pago</option><ListaOpciones op={formasDePago(cuentas.data).slice(1)} /></select>
          <select aria-label="Categoría" value={q.get('categoria') ?? ''} onChange={(e) => poner({ categoria: e.target.value })}><option value="">Todas las categorías</option><option value="sin">Sin categoría</option>{categorias.data?.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
        </div>
      {marcados.size > 0 && <div className="tira fija varios"><b>{ids.length} {ids.length === 1 ? 'seleccionado' : 'seleccionados'}</b>
        <select aria-label="Cambiar la categoría" value="" disabled={accion.isPending} onChange={(e) => clasificar(Number(e.target.value))}>{opcionesCategoria(categorias.data, null, 'Cambiar categoría…').map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <select aria-label="Cambiar la forma de pago" value="" disabled={accion.isPending} onChange={(e) => pagarCon(Number(e.target.value))}><option value="">Cambiar forma de pago…</option><ListaOpciones op={formasDePago(cuentas.data).slice(1)} /></select>
        <button type="button" className="boton chico texto-peligro" disabled={accion.isPending} onClick={() => setBorrar(true)}><Trash2 size={15} aria-hidden />Borrar</button><button type="button" className="boton chico" onClick={soltar}>Cancelar</button></div>}
      {!data ? <Carga error={error} /> : (
        <section className="panel tablero" data-eligiendo={eligiendo || marcados.size > 0 || undefined}>
          {data.filas.length > 0 && <div className="elegir"><label><input type="checkbox" checked={todos} ref={(el) => { if (el) el.indeterminate = marcados.size > 0 && !todos; }} onChange={() => (todos ? soltar() : setMarcados(new Set([...marcados, ...pagina])))} />Seleccionar todos</label>
            {todos && data.paginas > 1 && marcados.size < Math.min(data.cantidad, 500) && <button type="button" className="enlace" disabled={trayendo} onClick={marcarLista}>{data.cantidad > 500 ? 'Seleccionar los 500 más recientes' : `Seleccionar los ${data.cantidad} de todas las páginas`}</button>}
            {!eligiendo && marcados.size === 0 && <button type="button" className="enlace solo-movil" onClick={() => setEligiendo(true)}>Escoger algunos</button>}</div>}
          <TablaMovimientos filas={data.filas} marcados={marcados} marcar={marcar} aparte={!todo} vacio={todo || hayFiltro ? undefined : 'No tiene movimientos aparte en este periodo'} />
          {!todo && data.cantidad === 0 && <p className="suave pie-vacio">Lo que cargó a un presupuesto se ve en <Link to={mes === 'todos' ? '/plan' : `/plan/${mes}`}>Presupuesto</Link>.{q.get('buscar') && <> <button type="button" className="enlace" onClick={() => poner({ todo: '1' })}>Buscar ahí también</button></>}</p>}
          {data.paginas > 1 && <div className="paginas"><button type="button" className="boton chico" disabled={data.pagina === 0} onClick={() => poner({ pagina: String(data.pagina - 1) })}>Más recientes</button><span className="suave">Página {data.pagina + 1} de {data.paginas}</span><button type="button" className="boton chico" disabled={data.pagina + 1 >= data.paginas} onClick={() => poner({ pagina: String(data.pagina + 1) })}>Más antiguos</button></div>}
        </section>
      )}
      {nuevo && <EditorMovimiento cerrar={() => setNuevo(false)} />}
      {borrar && <Confirmar titulo={`Borrar ${cuantos}`} boton={`Borrar ${ids.length}`} cerrar={() => setBorrar(false)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: '/movimientos/borrar', cuerpo: { ids }, listo: ids.length === 1 ? 'Movimiento borrado' : `${cuantos} borrados` }, { onSuccess: soltar, onSettled: () => setBorrar(false) })}>
        <p>Se {ids.length === 1 ? 'borrará' : 'borrarán'} <b>{cuantos}</b>{elegidos.length === ids.length && elegidos.length <= 3 ? `: ${elegidos.map((f) => f.comercio || 'Sin descripción').join(', ')}` : ''}. Si alguno pagó una línea del presupuesto o una deuda, vuelve a quedar pendiente. No se puede deshacer.</p></Confirmar>}
    </>
  );
}
