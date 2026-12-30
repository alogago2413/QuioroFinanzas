import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeftRight, CreditCard, Link2, Pencil, Plus, Scale, Search, Trash2, FileSpreadsheet } from 'lucide-react';
import { fechaCorta, fechaEnMes, hoy, nombreMes, sumarMeses } from '../../../shared/fechas.ts';
import { usar, usarAccion } from '../api.ts';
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
/** Límite, usado y disponible de una de crédito. Cambia solo con cada compra y cada pago. */
function Credito({ c, poner, titulo }: { c: Cuenta; poner: () => void; titulo?: ReactNode }) {
  if (c.saldo == null || !c.limite) return (
    <div className="credito">{titulo}<p className="suave">{c.saldo == null ? 'Escriba cuánto debe hoy y su límite. Desde ahí, cada compra y cada pago lo actualizan solos.' : <>Debe <b><Dinero v={Math.max(-c.saldo, 0)} m={c.moneda} /></b>. Escriba el límite para ver cuánto le queda.</>}</p><div className="acciones"><button type="button" className="boton chico" onClick={poner}>Poner límite y saldo</button></div></div>);
  const usado = Math.max(-c.saldo, 0);
  const queda = c.limite + c.saldo;
  const parte = Math.round(usado / c.limite * 100);
  return (
    <div className="credito">{titulo}
      <dl><div><dt>Límite</dt><dd><Dinero v={c.limite} m={c.moneda} /></dd></div><div><dt>Usado</dt><dd><Dinero v={usado} m={c.moneda} /></dd></div><div><dt>{queda < 0 ? 'Se pasó por' : 'Disponible'}</dt><dd><Dinero v={Math.abs(queda)} m={c.moneda} tono={queda < 0 ? 'negativo' : 'positivo'} /></dd></div></dl>
      <Barra valor={usado} total={c.limite} tono={parte > 80 ? 'negativo' : 'primario'} />
      <small>Lleva usado el {parte} % del límite{c.saldo > 0 && <>. Tiene <Dinero v={c.saldo} m={c.moneda} /> a favor</>}.</small>
    </div>);
}

/** Una de débito sin cuenta: se escoge de dónde sale y sus compras se rebajan de ahí. */
function LigarCuenta({ c, cuentas, agregar }: { c: Cuenta; cuentas: Cuenta[]; agregar: () => void }) {
  const accion = usarAccion();
  const posibles = cuentas.filter((x) => x.tipo === 'cuenta' && x.activo && x.moneda === c.moneda).sort((a, b) => Number(b.institucion === c.institucion) - Number(a.institucion === c.institucion));
  const { tipo, nombre, institucion, ultimos4, alias_wallet, moneda, color, limite, dia_corte, dia_pago, activo } = c;
  const ligar = (b: Cuenta) => accion.mutate({ ruta: `/cuentas/${c.id}`, metodo: 'PUT', cuerpo: { tipo, nombre, institucion, ultimos4, alias_wallet, moneda, color, limite, dia_corte, dia_pago, activo: Boolean(activo), banco_id: b.id }, listo: `${c.nombre} quedó ligada a ${b.nombre}` });
  return (
    <section className="panel"><h2>¿De cuál cuenta sale lo que paga con esta tarjeta?</h2>
      <p className="suave">Al ligarla, cada compra se rebaja sola de esa cuenta y se ve también ahí.{posibles.some((x) => x.saldo != null) && ' Las que ya anotó después de definir el saldo de la cuenta también se rebajan.'}</p>
      <div className="acciones">{posibles.map((b) => <button key={b.id} type="button" className="boton" disabled={accion.isPending} onClick={() => ligar(b)}><Link2 size={16} aria-hidden />{b.nombre}{b.ultimos4 && ` •• ${b.ultimos4}`}</button>)}<button type="button" className="boton" onClick={agregar}><Plus size={16} aria-hidden />{posibles.length ? 'Es otra cuenta' : 'Agregar la cuenta'}</button></div>
    </section>);
}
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
  const [abrir, setAbrir] = useState<'nueva' | 'editar' | 'borrar' | 'saldo' | 'pagar' | 'cuenta' | null>(null);
  const [ajustar, setAjustar] = useState<Cuenta | null>(null);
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
  const deCredito = tarjetas.filter((x) => esCredito(x) && x.activo);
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
      <span><b>{x.nombre}</b><I size={19} aria-hidden /></span><small>{detalleCuenta(x)}</small><span className="sale"><Dinero v={g.gasto} /></span><small>{g.cantidad ? compras(g.cantidad) : 'Sin compras este mes'}</small>{esCredito(x) && x.saldo != null && x.limite > 0 && <small>Le quedan <Dinero v={Math.max(x.limite + x.saldo, 0)} m={x.moneda} /></small>}{x.id === ver && <Viendo />}</Link>); };
  const desde = banco ?? cuentas.data.find((x) => x.activo && x.tipo === 'cuenta' && x.moneda === c?.moneda);
  const pago: Partial<Movimiento> = c ? { tipo: 'transferencia', cuenta_destino_id: c.id, cuenta_id: desde?.id ?? null, moneda: desde?.moneda ?? c.moneda, monto: (desde?.moneda ?? c.moneda) === c.moneda ? Math.max(debe ?? 0, 0) : 0, comercio: `Pago de ${c.nombre}` } : {};
  return (
    <>
      <Encabezado titulo="Tarjetas" bajada="Con qué paga. El dinero de sus bancos está en Cuentas."><MesNav mes={mes} ir={(m) => navegar(ruta(id, m), { replace: true })} hasta={hoy().slice(0, 7)} /><Link className="boton" to={`/movimientos?mes=${mes}${c ? `&cuenta=${c.id}` : '&tarjetas=1'}`}><Search size={17} aria-hidden />Buscar</Link><Link className="boton" to={`/estado-de-cuenta${c ? `?cuenta=${c.id}` : ''}`}><FileSpreadsheet size={17} aria-hidden />Subir estado de cuenta</Link><button type="button" className="boton primario" onClick={() => setAbrir('nueva')}><Plus size={17} aria-hidden />Agregar tarjeta</button></Encabezado>
      <nav className="fichas-tarjeta" aria-label="Tarjetas">
        <Link to={ruta()} className="ficha-tarjeta" data-clara aria-current={!c || undefined}><span><b>Todas</b><CreditCard size={19} aria-hidden /></span><small>{tarjetas.length} {tarjetas.length === 1 ? 'tarjeta' : 'tarjetas'}</small><span className="sale"><Dinero v={gasto(undefined).gasto} /></span><small>{compras(gasto(undefined).cantidad)}</small>{!c && <Viendo />}</Link>
        {tarjetas.map(ficha)}
      </nav>
      {!c ? <h2 className="grande">Todas sus tarjetas</h2> : <Escogida c={c} detalle={detalleCuenta(c)}>
        <button type="button" className="boton primario" onClick={() => setAbrir('editar')}><Pencil size={16} aria-hidden />Editar tarjeta</button>
        {credito && <button type="button" className="boton" onClick={() => setAbrir('pagar')}><ArrowLeftRight size={16} aria-hidden />Pagar tarjeta</button>}
        {!usaBanco(c) && <button type="button" className="boton" onClick={() => setAbrir('saldo')}><Scale size={16} aria-hidden />{credito ? 'Límite y saldo' : c.saldo == null ? 'Llevar el saldo' : 'Corregir saldo'}</button>}
        <button type="button" className="boton texto-peligro" onClick={() => setAbrir('borrar')}><Trash2 size={16} aria-hidden />Borrar</button>
      </Escogida>}
      {credito && <section className="panel"><h2>Su crédito hoy</h2><Credito c={c} poner={() => setAbrir('saldo')} /></section>}
      {!c && deCredito.length > 0 && <section className="panel"><h2>Sus tarjetas de crédito hoy</h2><div className="creditos">{deCredito.map((x) => <Credito key={x.id} c={x} poner={() => setAjustar(x)} titulo={<h3><Link to={ruta(x.id)}>{x.nombre}</Link></h3>} />)}</div></section>}
      {c?.tipo === 'debito' && !banco && <LigarCuenta c={c} cuentas={cuentas.data} agregar={() => setAbrir('cuenta')} />}
      <div className="kpis">
        <div data-tono="heroe"><span className="rot">Salió en {nombreMes(mes, false)}</span><span className="valor"><Dinero v={actual.gasto} /></span><small>{compras(actual.cantidad)}</small></div>
        <div data-tono="info"><span className="rot">El mes anterior</span><span className="valor"><Dinero v={previo.gasto} /></span><small>{cambio === 0 ? 'Igual que este mes' : <>Este mes lleva <Dinero v={Math.abs(cambio)} /> {cambio > 0 ? 'más' : 'menos'}</>}</small></div>
        {c && !credito && !banco && debe != null && <div data-tono="entra"><span className="rot">Disponible</span><span className="valor"><Dinero v={-debe} m={c.moneda} tono={debe > 0 ? 'negativo' : undefined} /></span><small>Definido el {fechaCorta(c.saldo_fecha)}</small></div>}
        {banco && <div data-tono="entra"><span className="rot">{credito ? 'Se paga desde' : 'Sale de'}</span><span className="valor"><Link to={`/cuentas/${banco.id}`}>{banco.nombre}</Link></span><small>{banco.saldo != null ? <>Disponible <Dinero v={banco.saldo} m={banco.moneda} /></> : 'No lleva saldo'}</small></div>}
        {c && credito && (c.dia_corte > 0 || c.dia_pago > 0) && <div data-tono="ahorro"><span className="rot">{c.dia_pago ? 'Próximo pago' : 'Próximo corte'}</span><span className="valor">{fechaCorta(proxima(c.dia_pago || c.dia_corte))}</span><small>{c.dia_pago > 0 && c.dia_corte > 0 ? `Corta el ${fechaCorta(proxima(c.dia_corte))}` : ''}</small></div>}
      </div>
      <div className="dos iguales">
        <section className="panel"><h2>En qué se fue</h2>{porCategoria.length === 0 ? <Vacio titulo="Sin compras este mes" /> : porCategoria.slice(0, 8).map((x) => { const cat = categorias.data?.find((y) => y.id === x.k); return (
          <div key={x.k ?? 0} className="medida con-icono"><IconoCategoria c={cat} /><div><Link to={`/movimientos?mes=${mes}&categoria=${x.k ?? 'sin'}${c ? `&cuenta=${c.id}` : '&tarjetas=1'}`}>{cat?.nombre ?? 'Sin categoría'}</Link><span><Dinero v={x.gasto} /> <small>{Math.round(x.gasto / Math.max(actual.gasto, 1) * 100)} %</small></span><Barra valor={x.gasto} total={porCategoria[0]!.gasto} color={cat?.color ?? 0} /></div></div>); })}</section>
        <div className="pila">
          <section className="panel"><h2>Dónde gastó más</h2>{porComercio.length === 0 ? <Vacio titulo="Sin compras este mes" /> : <ul className="lista">{porComercio.map((x) => <li key={x.k}><span className="crece"><b>{x.k || 'Sin descripción'}</b><small>{compras(x.cantidad)}</small></span><Dinero v={x.gasto} /></li>)}</ul>}</section>
          {r.meses.some((m) => gasto(ver, m).gasto > 0) && <section className="panel"><h2>Últimos seis meses</h2><Columnas alto={180} series={[{ clave: 'gasto', nombre: 'Gasto', color: c?.color || 6 }]} datos={r.meses.map((m) => ({ mes: m, gasto: gasto(ver, m).gasto }))} /></section>}
        </div>
      </div>
      <div className="seccion-alto"><h2>{c ? 'Movimientos' : 'Compras'} de {nombreMes(mes, false)}</h2>{movs.data && movs.data.paginas > 1 && <Link to={`/movimientos?mes=${mes}${c ? `&cuenta=${c.id}` : '&tarjetas=1'}`} className="suave">Ver los {movs.data.cantidad}</Link>}</div>
      <section className="panel tablero">{movs.data ? <TablaMovimientos filas={movs.data.filas} vacio="Sin movimientos en este mes" /> : <Carga error={movs.error} />}</section>
      {abrir === 'nueva' && <EditorCuenta clase="tarjeta" cerrar={cerrar} />}
      {abrir === 'editar' && c && <EditorCuenta clase="tarjeta" c={c} cerrar={cerrar} />}
      {abrir === 'borrar' && c && <BorrarCuenta c={c} cerrar={cerrar} />}
      {abrir === 'saldo' && c && <AjustarSaldo c={c} cerrar={cerrar} />}
      {ajustar && <AjustarSaldo c={ajustar} cerrar={() => setAjustar(null)} />}
      {abrir === 'cuenta' && c && <EditorCuenta clase="cuenta" inicial={{ institucion: c.institucion, moneda: c.moneda }} cerrar={cerrar} />}
      {abrir === 'pagar' && c && <EditorMovimiento titulo={`Pagar ${c.nombre}`} inicial={pago} cerrar={cerrar} />}
    </>
  );
}
