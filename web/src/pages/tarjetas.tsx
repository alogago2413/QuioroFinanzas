import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeftRight, CreditCard, Pencil, Plus, Scale, Trash2 } from 'lucide-react';
import { fechaCorta, fechaEnMes, hoy, nombreMes, sumarMeses } from '../../../shared/fechas.ts';
import { usar } from '../api.ts';
import type { Categoria, Cuenta, Movimiento } from '../tipos.ts';
import { Barra, Carga, detalleCuenta, Dinero, Encabezado, Escogida, esTarjeta, ICONO_CUENTA, IconoCategoria, MesNav, Vacio, Viendo } from '../ui/base.tsx';
import { Columnas } from '../ui/graficos.tsx';
import { AjustarSaldo, BorrarCuenta, EditorCuenta, usaBanco } from './editor-cuenta.tsx';
import { EditorMovimiento } from './movimiento-editor.tsx';
import { TablaMovimientos, type Pagina } from './movimientos.tsx';

interface Resumen { mes: string; meses: string[]; filas: { cuenta_id: number | null; mes: string; gasto: number; cantidad: number }[]; comercios: { cuenta_id: number | null; comercio: string; gasto: number; cantidad: number }[]; categorias: { cuenta_id: number | null; categoria_id: number | null; gasto: number; cantidad: number }[] }
const esCredito = (c: Cuenta) => c.tipo === 'credito';
/** La próxima vez que cae ese día del mes. */
const proxima = (dia: number) => { const mes = hoy().slice(0, 7); const f = fechaEnMes(mes, dia); return f >= hoy() ? f : fechaEnMes(sumarMeses(mes, 1), dia); };
const compras = (n: number) => `${n} ${n === 1 ? 'compra' : 'compras'}`;

/** Lo que se paga con cada tarjeta. Las cuentas donde está el dinero tienen su propia página. */
export default function Tarjetas() {
  const { id } = useParams();
  const [q] = useSearchParams();
  const navegar = useNavigate();
  const mes = q.get('mes') ?? hoy().slice(0, 7);
  const cuentas = usar<Cuenta[]>('/cuentas');
  const categorias = usar<Categoria[]>('/categorias');
  const { data: r, error } = usar<Resumen>(`/tarjetas?mes=${mes}`);
  const movs = usar<Pagina>(`/movimientos?mes=${mes}${id ? `&cuenta=${id}` : '&tarjetas=1'}`);
  const [abrir, setAbrir] = useState<'nueva' | 'editar' | 'borrar' | 'saldo' | 'pagar' | null>(null);
  // En el teléfono las fichas se deslizan: la escogida debe quedar a la vista.
  const lista = Boolean(r && cuentas.data);
  useEffect(() => { document.querySelector('.ficha-tarjeta[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [id, lista]);
  if (!r || !cuentas.data) return <Carga error={error ?? cuentas.error} />;
  const cerrar = () => setAbrir(null);
  const ruta = (x?: number | string, m = mes) => `/tarjetas${x ? `/${x}` : ''}?mes=${m}`;
  const suyas = new Set(cuentas.data.filter((x) => esTarjeta(x.tipo)).map((x) => x.id));
  const esSuya = (x: number | undefined, f: { cuenta_id: number | null }) => (x === undefined ? f.cuenta_id != null && suyas.has(f.cuenta_id) : f.cuenta_id === x);
  const gasto = (x: number | undefined, m = mes) => r.filas.filter((f) => f.mes === m && esSuya(x, f)).reduce((t, f) => ({ gasto: t.gasto + f.gasto, cantidad: t.cantidad + f.cantidad }), { gasto: 0, cantidad: 0 });
  const c = cuentas.data.find((x) => String(x.id) === id);
  if (c && !suyas.has(c.id)) return <Navigate to={`/cuentas/${c.id}?mes=${mes}`} replace />;
  const banco = cuentas.data.find((x) => x.id === c?.banco_id);
  const tarjetas = cuentas.data.filter((x) => suyas.has(x.id) && (x.activo || x === c || gasto(x.id).gasto > 0)).sort((a, b) => b.activo - a.activo || a.tipo.localeCompare(b.tipo));
  const ver = c?.id;
  const actual = gasto(ver);
  const previo = gasto(ver, sumarMeses(mes, -1));
  const cambio = actual.gasto - previo.gasto;
  const credito = c != null && esCredito(c);
  const debe = c?.saldo == null ? null : -c.saldo;
  const juntar = <T extends { cuenta_id: number | null; gasto: number; cantidad: number }, K>(filas: T[], clave: (f: T) => K) => [...Map.groupBy(filas.filter((f) => esSuya(ver, f)), clave)].map(([k, l]) => ({ k, gasto: l.reduce((t, f) => t + f.gasto, 0), cantidad: l.reduce((t, f) => t + f.cantidad, 0) })).sort((a, b) => b.gasto - a.gasto);
  const porCategoria = juntar(r.categorias, (f) => f.categoria_id);
  const porComercio = juntar(r.comercios, (f) => f.comercio).slice(0, 7);
  const ficha = (x: Cuenta) => { const g = gasto(x.id); const I = ICONO_CUENTA[x.tipo]; return (
    <Link key={x.id} to={ruta(x.id)} className="ficha-tarjeta" data-color={x.color} data-inactiva={!x.activo || undefined} aria-current={x.id === ver || undefined}>
      <span><b>{x.nombre}</b><I size={19} aria-hidden /></span><small>{detalleCuenta(x)}</small><span className="sale"><Dinero v={g.gasto} /></span><small>{g.cantidad ? compras(g.cantidad) : 'Sin compras este mes'}</small>{x.id === ver && <Viendo />}</Link>); };
  const desde = banco ?? cuentas.data.find((x) => x.activo && x.tipo === 'cuenta' && x.moneda === c?.moneda);
  const pago: Partial<Movimiento> = c ? { tipo: 'transferencia', cuenta_destino_id: c.id, cuenta_id: desde?.id ?? null, moneda: desde?.moneda ?? c.moneda, monto: (desde?.moneda ?? c.moneda) === c.moneda ? Math.max(debe ?? 0, 0) : 0, comercio: `Pago de ${c.nombre}` } : {};
  return (
    <>
      <Encabezado titulo="Tarjetas" bajada="Con qué paga. El dinero de sus bancos está en Cuentas."><MesNav mes={mes} ir={(m) => navegar(ruta(id, m), { replace: true })} hasta={hoy().slice(0, 7)} /><button type="button" className="boton primario" onClick={() => setAbrir('nueva')}><Plus size={17} aria-hidden />Agregar tarjeta</button></Encabezado>
      <nav className="fichas-tarjeta" aria-label="Tarjetas">
        <Link to={ruta()} className="ficha-tarjeta" data-clara aria-current={!c || undefined}><span><b>Todas</b><CreditCard size={19} aria-hidden /></span><small>{tarjetas.length} {tarjetas.length === 1 ? 'tarjeta' : 'tarjetas'}</small><span className="sale"><Dinero v={gasto(undefined).gasto} /></span><small>{compras(gasto(undefined).cantidad)}</small>{!c && <Viendo />}</Link>
        {tarjetas.map(ficha)}
      </nav>
      {!c ? <h2 className="grande">Todas sus tarjetas</h2> : <Escogida c={c} detalle={detalleCuenta(c)}>
        <button type="button" className="boton primario" onClick={() => setAbrir('editar')}><Pencil size={16} aria-hidden />Editar tarjeta</button>
        {credito && <button type="button" className="boton" onClick={() => setAbrir('pagar')}><ArrowLeftRight size={16} aria-hidden />Pagar tarjeta</button>}
        {!usaBanco(c) && <button type="button" className="boton" onClick={() => setAbrir('saldo')}><Scale size={16} aria-hidden />{c.saldo == null ? 'Llevar el saldo' : 'Corregir saldo'}</button>}
        <button type="button" className="boton texto-peligro" onClick={() => setAbrir('borrar')}><Trash2 size={16} aria-hidden />Borrar</button>
      </Escogida>}
      <div className="kpis">
        <div data-tono="heroe"><span className="rot">Salió en {nombreMes(mes, false)}</span><span className="valor"><Dinero v={actual.gasto} /></span><small>{compras(actual.cantidad)}</small></div>
        <div data-tono="info"><span className="rot">El mes anterior</span><span className="valor"><Dinero v={previo.gasto} /></span><small>{cambio === 0 ? 'Igual que este mes' : <>Este mes lleva <Dinero v={Math.abs(cambio)} /> {cambio > 0 ? 'más' : 'menos'}</>}</small></div>
        {c && debe != null && <div data-tono={credito ? 'sale' : 'entra'}><span className="rot">{credito ? (debe < 0 ? 'Saldo a favor' : 'Debe') : 'Disponible'}</span><span className="valor"><Dinero v={credito ? Math.abs(debe) : -debe} m={c.moneda} tono={!credito && debe > 0 ? 'negativo' : undefined} /></span>{credito && c.limite > 0 && <Barra valor={Math.max(debe, 0)} total={c.limite} tono={debe > c.limite * 0.8 ? 'negativo' : 'primario'} />}<small>{credito && c.limite > 0 ? <>Le quedan <Dinero v={c.limite - debe} m={c.moneda} /> del límite</> : `Definido el ${fechaCorta(c.saldo_fecha)}`}</small></div>}
        {banco && <div data-tono="entra"><span className="rot">{credito ? 'Se paga desde' : 'Sale de'}</span><span className="valor"><Link to={`/cuentas/${banco.id}`}>{banco.nombre}</Link></span><small>{banco.saldo != null ? <>Disponible <Dinero v={banco.saldo} m={banco.moneda} /></> : 'No lleva saldo'}</small></div>}
        {c && credito && (c.dia_corte > 0 || c.dia_pago > 0) && <div data-tono="ahorro"><span className="rot">{c.dia_pago ? 'Próximo pago' : 'Próximo corte'}</span><span className="valor">{fechaCorta(proxima(c.dia_pago || c.dia_corte))}</span><small>{c.dia_pago > 0 && c.dia_corte > 0 ? `Corta el ${fechaCorta(proxima(c.dia_corte))}` : ''}</small></div>}
      </div>
      <div className="dos iguales">
        <section className="panel"><h2>En qué se fue</h2>{porCategoria.length === 0 ? <Vacio titulo="Sin compras este mes" /> : porCategoria.slice(0, 8).map((x) => { const cat = categorias.data?.find((y) => y.id === x.k); return (
          <div key={x.k ?? 0} className="medida con-icono"><IconoCategoria c={cat} /><div><Link to={`/movimientos?mes=${mes}&todo=1&categoria=${x.k ?? 'sin'}${c ? `&cuenta=${c.id}` : '&tarjetas=1'}`}>{cat?.nombre ?? 'Sin categoría'}</Link><span><Dinero v={x.gasto} /> <small>{Math.round(x.gasto / Math.max(actual.gasto, 1) * 100)} %</small></span><Barra valor={x.gasto} total={porCategoria[0]!.gasto} color={cat?.color ?? 0} /></div></div>); })}</section>
        <div className="pila">
          <section className="panel"><h2>Dónde gastó más</h2>{porComercio.length === 0 ? <Vacio titulo="Sin compras este mes" /> : <ul className="lista">{porComercio.map((x) => <li key={x.k}><span className="crece"><b>{x.k || 'Sin descripción'}</b><small>{compras(x.cantidad)}</small></span><Dinero v={x.gasto} /></li>)}</ul>}</section>
          {r.meses.some((m) => gasto(ver, m).gasto > 0) && <section className="panel"><h2>Últimos seis meses</h2><Columnas alto={180} series={[{ clave: 'gasto', nombre: 'Gasto', color: c?.color || 6 }]} datos={r.meses.map((m) => ({ mes: m, gasto: gasto(ver, m).gasto }))} /></section>}
        </div>
      </div>
      <div className="seccion-alto"><h2>{c ? 'Movimientos' : 'Compras'} de {nombreMes(mes, false)}</h2>{movs.data && movs.data.paginas > 1 && <Link to={`/movimientos?mes=${mes}&todo=1${c ? `&cuenta=${c.id}` : '&tarjetas=1'}`} className="suave">Ver los {movs.data.cantidad}</Link>}</div>
      <section className="panel tablero">{movs.data ? <TablaMovimientos filas={movs.data.filas} vacio="Sin movimientos en este mes" /> : <Carga error={movs.error} />}</section>
      {abrir === 'nueva' && <EditorCuenta clase="tarjeta" cerrar={cerrar} />}
      {abrir === 'editar' && c && <EditorCuenta clase="tarjeta" c={c} cerrar={cerrar} />}
      {abrir === 'borrar' && c && <BorrarCuenta c={c} cerrar={cerrar} />}
      {abrir === 'saldo' && c && <AjustarSaldo c={c} cerrar={cerrar} />}
      {abrir === 'pagar' && c && <EditorMovimiento titulo={`Pagar ${c.nombre}`} inicial={pago} cerrar={cerrar} />}
    </>
  );
}
