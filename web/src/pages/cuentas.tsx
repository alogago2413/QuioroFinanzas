import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeftRight, CircleHelp, CreditCard, Landmark, Pencil, Plus, Scale, Search, Trash2, FileSpreadsheet } from 'lucide-react';
import { fechaCorta, hoy, nombreMes } from '../../../shared/fechas.ts';
import { usar } from '../api.ts';
import type { Cuenta, Tasa } from '../tipos.ts';
import { Carga, detalleCuenta, Dinero, Encabezado, enColones, Escogida, esTarjeta, ICONO_CUENTA, MesNav, Vacio, Viendo } from '../ui/base.tsx';
import { AjustarSaldo, BorrarCuenta, EditorCuenta, usaBanco } from './editor-cuenta.tsx';
import { EditorMovimiento } from './movimiento-editor.tsx';
import { TablaMovimientos, type Pagina } from './movimientos.tsx';

type Detalle = Pagina & { entro: number; salio: number };

/** Dónde está el dinero: cuentas de banco, SINPE y efectivo. Las tarjetas tienen su propia página. */
export default function Cuentas() {
  const { id } = useParams();
  const [q] = useSearchParams();
  const navegar = useNavigate();
  const mes = q.get('mes') ?? hoy().slice(0, 7);
  const { data, error } = usar<Cuenta[]>('/cuentas');
  const tasas = usar<Tasa[]>('/tasas');
  const [abrir, setAbrir] = useState<'nueva' | 'editar' | 'borrar' | 'saldo' | 'transferir' | 'anotar' | null>(null);
  const propias = data?.filter((x) => !esTarjeta(x.tipo)) ?? [];
  const c = data?.find((x) => String(x.id) === id) ?? (id ? undefined : propias.find((x) => x.tipo === 'cuenta' && x.activo));
  const movs = usar<Detalle>(`/movimientos?mes=${mes}&cuenta=${c?.id}`, Boolean(c));
  // Lo que se anotó sin decir con qué se pagó: aquí se encuentra para asignarlo.
  const sueltos = usar<Detalle>(`/movimientos?mes=${mes}&cuenta=sin`);
  const sin = id === 'sin';
  useEffect(() => { document.querySelector('.ficha-tarjeta[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [id, data, tasas.data]);
  if (!data || !tasas.data) return <Carga error={error ?? tasas.error} />;
  if (c && esTarjeta(c.tipo)) return <Navigate to={`/tarjetas/${c.id}?mes=${mes}`} replace />;
  const cerrar = () => setAbrir(null);
  const ruta = (x: number | string, m = mes) => `/cuentas/${x}?mes=${m}`;
  const orden = ['cuenta', 'sinpe', 'efectivo'];
  const fichas = propias.filter((x) => x.activo || x === c).sort((a, b) => b.activo - a.activo || orden.indexOf(a.tipo) - orden.indexOf(b.tipo));
  const conSaldo = propias.filter((x) => x.activo && x.saldo != null);
  const total = conSaldo.reduce((t, x) => t + enColones(x.saldo!, x.moneda, tasas.data), 0);
  const banco = c?.banco_id ? data.find((x) => x.id === c.banco_id) : undefined;
  const ligadas = c ? data.filter((x) => x.banco_id === c.id && x.activo) : [];
  const efectivo = c?.tipo === 'efectivo';
  return (
    <>
      <Encabezado titulo="Cuentas" bajada={conSaldo.length > 0 ? <>Tiene <b><Dinero v={total} /></b> {conSaldo.length === 1 ? 'en la cuenta que lleva saldo' : `en ${conSaldo.length} cuentas que llevan saldo`}{conSaldo.some((x) => x.saldo !== 0 && !enColones(x.saldo!, x.moneda, tasas.data)) && <>, sin contar las que no tienen tipo de cambio. <Link to="/monedas">Definirlo</Link></>}</> : 'Dónde está su dinero: bancos, SINPE y efectivo.'}>
        {(c || sin) && <MesNav mes={mes} ir={(m) => navegar(ruta(c?.id ?? 'sin', m), { replace: true })} hasta={hoy().slice(0, 7)} />}
        <Link className="boton" to={`/movimientos?mes=${mes}${sin ? '&cuenta=sin' : c ? `&cuenta=${c.id}` : ''}`}><Search size={17} aria-hidden />Buscar</Link>
        <Link className="boton" to={`/estado-de-cuenta${c && c.tipo !== 'efectivo' ? `?cuenta=${c.id}` : ''}`}><FileSpreadsheet size={17} aria-hidden />Subir estado de cuenta</Link>
        <button type="button" className="boton primario" onClick={() => setAbrir('nueva')}><Plus size={17} aria-hidden />Agregar cuenta</button>
      </Encabezado>
      <nav className="fichas-tarjeta" aria-label="Cuentas">{fichas.map((x) => { const I = ICONO_CUENTA[x.tipo]; const b = data.find((y) => y.id === x.banco_id); return (
        <Link key={x.id} to={ruta(x.id)} className="ficha-tarjeta" data-color={x.color} data-clara={x.tipo === 'efectivo' || undefined} data-inactiva={!x.activo || undefined} aria-current={x.id === c?.id || undefined}>
          <span><b>{x.nombre}</b><I size={19} aria-hidden /></span><small>{x.tipo === 'efectivo' ? 'Billetes y monedas' : b ? `Sale de ${b.nombre}` : detalleCuenta(x)}</small>
          {x.saldo != null ? <><span className="sale"><Dinero v={x.saldo} m={x.moneda} /></span><small>Disponible</small></> : <small className="sale-nota">Solo movimientos</small>}{x.id === c?.id && <Viendo />}</Link>); })}
        {(sin || (sueltos.data?.cantidad ?? 0) > 0) && <Link to={ruta('sin')} className="ficha-tarjeta" data-clara aria-current={sin || undefined}><span><b>Sin cuenta</b><CircleHelp size={19} aria-hidden /></span><small>No dice con qué se pagó</small><span className="sale">{sueltos.data?.cantidad ?? 0}</span><small>{sueltos.data?.cantidad === 1 ? 'movimiento' : 'movimientos'} de {nombreMes(mes, false)}</small>{sin && <Viendo />}</Link>}</nav>
      {sin && <>
        <section className="panel"><div className="panel-alto"><h2>Sin cuenta ni tarjeta</h2>{(sueltos.data?.cantidad ?? 0) > 0 && <Link className="boton chico" to={`/movimientos?mes=${mes}&cuenta=sin`}>Asignar varios a la vez</Link>}</div><p className="suave">Abra cada uno, toque Editar y diga con qué se pagó: así pasa a su cuenta o tarjeta. En el presupuesto siguen contando igual.</p></section>
        <section className="panel tablero">{sueltos.data ? <TablaMovimientos filas={sueltos.data.filas} vacio="Todos tienen su cuenta o tarjeta" /> : <Carga error={sueltos.error} />}</section>
      </>}
      {!propias.some((x) => x.tipo === 'cuenta') && <section className="panel"><Vacio titulo="Agregue su primera cuenta" accion={<button type="button" className="boton primario" onClick={() => setAbrir('nueva')}>Agregar cuenta</button>}>La cuenta es donde tiene el dinero. Basta con el nombre; nunca se guarda el número completo. Después puede ligarle sus tarjetas.</Vacio></section>}
      {c && <>
        <Escogida c={c} detalle={efectivo ? 'Billetes y monedas' : detalleCuenta(c)}>
          {efectivo ? <button type="button" className="boton" onClick={() => setAbrir('anotar')}><Plus size={16} aria-hidden />Anotar pago en efectivo</button> : <>
            <button type="button" className="boton primario" onClick={() => setAbrir('editar')}><Pencil size={16} aria-hidden />Editar cuenta</button>
            {!usaBanco(c) && <button type="button" className="boton" onClick={() => setAbrir('saldo')}><Scale size={16} aria-hidden />{c.saldo == null ? 'Llevar el saldo' : 'Corregir saldo'}</button>}
            <button type="button" className="boton" onClick={() => setAbrir('transferir')}><ArrowLeftRight size={16} aria-hidden />Transferir</button>
            <button type="button" className="boton texto-peligro" onClick={() => setAbrir('borrar')}><Trash2 size={16} aria-hidden />Borrar</button></>}
        </Escogida>
        <div className="kpis">
          {c.saldo != null && <div data-tono="heroe"><span className="rot">Disponible</span><span className="valor"><Dinero v={c.saldo} m={c.moneda} /></span><small>Saldo definido el {fechaCorta(c.saldo_fecha)}</small></div>}
          <div data-tono="entra"><span className="rot">Entró en {nombreMes(mes, false)}</span><span className="valor"><Dinero v={movs.data?.entro ?? 0} m={c.moneda} /></span></div>
          <div data-tono="sale"><span className="rot">Salió en {nombreMes(mes, false)}</span><span className="valor"><Dinero v={movs.data?.salio ?? 0} m={c.moneda} /></span></div>
        </div>
        {(ligadas.length > 0 || banco) && <section className="panel"><h2>{banco ? 'Cuenta ligada' : 'Tarjetas y SINPE ligados'}</h2><ul className="lista">{(banco ? [banco] : ligadas).map((x) => <li key={x.id}><span className="ficha" data-color={x.color} aria-hidden>{esTarjeta(x.tipo) ? <CreditCard size={16} /> : <Landmark size={16} />}</span><Link className="crece sin-estilo" to={`/${esTarjeta(x.tipo) ? 'tarjetas' : 'cuentas'}/${x.id}`}><b>{x.nombre}</b><small>{detalleCuenta(x)}{x.tipo === 'credito' ? '. Se paga desde aquí' : !banco ? '. Lo que paga sale de aquí' : ''}</small></Link></li>)}</ul></section>}
        <div className="seccion-alto"><h2>Movimientos de {nombreMes(mes, false)}</h2>{movs.data && movs.data.paginas > 1 && <Link to={`/movimientos?mes=${mes}&cuenta=${c.id}`} className="suave">Ver los {movs.data.cantidad}</Link>}</div>
        <section className="panel tablero">{movs.data ? <TablaMovimientos filas={movs.data.filas} vacio="Sin movimientos en este mes" /> : <Carga error={movs.error} />}</section>
      </>}
      {abrir === 'nueva' && <EditorCuenta clase="cuenta" cerrar={cerrar} />}
      {abrir === 'editar' && c && <EditorCuenta clase="cuenta" c={c} cerrar={cerrar} />}
      {abrir === 'borrar' && c && <BorrarCuenta c={c} cerrar={cerrar} />}
      {abrir === 'saldo' && c && <AjustarSaldo c={c} cerrar={cerrar} />}
      {abrir === 'transferir' && c && <EditorMovimiento titulo="Transferir" inicial={{ tipo: 'transferencia', cuenta_id: c.id, moneda: c.moneda }} cerrar={cerrar} />}
      {abrir === 'anotar' && c && <EditorMovimiento titulo="Anotar pago en efectivo" inicial={{ tipo: 'gasto', cuenta_id: c.id }} cerrar={cerrar} />}
    </>
  );
}
