import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeftRight, Pencil, Plus, Wallet } from 'lucide-react';
import { fechaCorta, fechaEnMes, hoy, nombreMes, sumarMeses } from '../../../shared/fechas.ts';
import { usar, usarAccion } from '../api.ts';
import type { Categoria, Cuenta, Movimiento } from '../tipos.ts';
import { Barra, Carga, Confirmar, Dinero, Encabezado, Formulario, ICONO_CUENTA, IconoCategoria, MesNav, TIPO_CUENTA, Vacio, Ventana } from '../ui/base.tsx';
import { Columnas } from '../ui/graficos.tsx';
import { EditorMovimiento } from './movimiento-editor.tsx';
import { TablaMovimientos, type Pagina } from './movimientos.tsx';

interface Resumen { mes: string; meses: string[]; filas: { cuenta_id: number | null; mes: string; gasto: number; cantidad: number }[]; comercios: { cuenta_id: number | null; comercio: string; gasto: number; cantidad: number }[]; categorias: { cuenta_id: number | null; categoria_id: number | null; gasto: number; cantidad: number }[] }
const esCredito = (c: Cuenta) => c.tipo === 'credito';
/** La próxima vez que cae ese día del mes. */
const proxima = (dia: number) => { const mes = hoy().slice(0, 7); const f = fechaEnMes(mes, dia); return f >= hoy() ? f : fechaEnMes(sumarMeses(mes, 1), dia); };
const detalle = (c: Cuenta) => [c.institucion || TIPO_CUENTA[c.tipo], c.ultimos4 && `•• ${c.ultimos4}`].filter(Boolean).join(' ');
const compras = (n: number) => `${n} ${n === 1 ? 'compra' : 'compras'}`;

function EditorCuenta({ c, cerrar }: { c?: Cuenta; cerrar: () => void }) {
  const accion = usarAccion();
  const [borrar, setBorrar] = useState(false);
  const tarjeta = (v: Record<string, unknown>) => v.tipo === 'credito' || v.tipo === 'debito';
  if (borrar && c) return <Confirmar titulo="Borrar" boton="Borrar" cerrar={() => setBorrar(false)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/cuentas/${c.id}`, metodo: 'DELETE', listo: 'Borrada' }, { onSuccess: cerrar })}><p>Se borrará “{c.nombre}”. Si ya tiene movimientos, desactívela en su lugar.</p></Confirmar>;
  return (
    <Ventana titulo={c ? 'Editar tarjeta o cuenta' : 'Nueva tarjeta o cuenta'} cerrar={cerrar}>
      <Formulario boton="Guardar" cerrar={cerrar} ocupado={accion.isPending} borrar={c ? () => setBorrar(true) : undefined}
        inicial={{ nombre: '', tipo: 'credito', institucion: '', ultimos4: '', alias_wallet: '', color: 1, limite: 0, dia_corte: 0, dia_pago: 0, ...c, activo: c ? Boolean(c.activo) : true }}
        campos={[
          { n: 'tipo', e: 'Tipo', t: 'lista', op: Object.entries(TIPO_CUENTA).filter(([k]) => k !== 'efectivo') }, { n: 'nombre', e: 'Nombre', t: 'texto', max: 60 },
          { n: 'institucion', e: 'Banco o entidad', t: 'texto', opcional: true, max: 60, media: true }, { n: 'ultimos4', e: 'Últimos 4 dígitos', t: 'texto', opcional: true, max: 4, media: true, si: tarjeta },
          { n: 'alias_wallet', e: 'Nombre en Wallet', t: 'texto', opcional: true, max: 80, si: tarjeta, ayuda: 'Tal como aparece en el iPhone. Así cada compra llega a la tarjeta correcta.' },
          { n: 'limite', e: 'Límite de crédito', t: 'monto', opcional: true, si: (v) => v.tipo === 'credito' },
          { n: 'dia_corte', e: 'Día de corte', t: 'dia', opcional: true, media: true, si: (v) => v.tipo === 'credito' }, { n: 'dia_pago', e: 'Día de pago', t: 'dia', opcional: true, media: true, si: (v) => v.tipo === 'credito' },
          { n: 'color', e: 'Color', t: 'color' }, { n: 'activo', e: 'Activa', t: 'si', ayuda: 'Apáguela para ocultarla sin perder el historial.' },
        ]}
        guardar={({ id: _i, user_id: _u, alias_norm: _a, saldo: _s, saldo_ref: _r, saldo_fecha: _f, saldo_mov: _m, ...v }) => accion.mutate({ ruta: c ? `/cuentas/${c.id}` : '/cuentas', metodo: c ? 'PUT' : 'POST', cuerpo: v, listo: 'Guardado' }, { onSuccess: cerrar })} />
    </Ventana>
  );
}


function AjustarSaldo({ c, cerrar }: { c: Cuenta; cerrar: () => void }) {
  const accion = usarAccion();
  const credito = esCredito(c);
  const guardar = (saldo: number | null, listo: string) => accion.mutate({ ruta: `/cuentas/${c.id}/saldo`, metodo: 'PUT', cuerpo: { saldo }, listo }, { onSuccess: cerrar });
  return (
    <Ventana titulo={`Saldo de ${c.nombre}`} cerrar={cerrar}>
      <Formulario boton="Guardar saldo" cerrar={cerrar} ocupado={accion.isPending} inicial={{ favor: !credito && (c.saldo ?? 0) < 0 ? -1 : 1, monto: Math.abs(c.saldo ?? 0) }}
        campos={[{ n: 'monto', e: credito ? 'Cuánto debe hoy en esta tarjeta' : 'Cuánto hay hoy en esta cuenta', t: 'monto', grande: true, opcional: true, ayuda: 'Escriba el que muestra su banco en este momento. Desde aquí Caudal lo actualiza con cada compra, ingreso y transferencia de esta cuenta.' },
          { n: 'favor', e: 'Ese monto es', t: 'segmento', op: credito ? [[1, 'Lo que debo'], [-1, 'Saldo a favor']] : [[1, 'Disponible'], [-1, 'Sobregiro']] }]}
        extra={() => (c.saldo == null ? null : <button type="button" className="enlace" onClick={() => guardar(null, 'Ya no se lleva el saldo')}>Dejar de llevar el saldo de esta cuenta</button>)}
        guardar={(v) => guardar(Number(v.monto) * Number(v.favor) * (credito ? -1 : 1) || 0, 'Saldo guardado')} />
    </Ventana>
  );
}

/** Lo que sale por cada tarjeta. Las fichas de arriba escogen qué se ve abajo; el efectivo es una forma de pago más. */
export default function Tarjetas() {
  const { id } = useParams();
  const [q] = useSearchParams();
  const navegar = useNavigate();
  const mes = q.get('mes') ?? hoy().slice(0, 7);
  const cuentas = usar<Cuenta[]>('/cuentas');
  const categorias = usar<Categoria[]>('/categorias');
  const { data: r, error } = usar<Resumen>(`/tarjetas?mes=${mes}`);
  const movs = usar<Pagina>(`/movimientos?mes=${mes}${id ? `&cuenta=${id}` : '&tipo=gasto'}`);
  const [abrir, setAbrir] = useState<'nueva' | 'editar' | 'saldo' | 'transferir' | 'anotar' | null>(null);
  // En el teléfono las fichas se deslizan: la escogida debe quedar a la vista.
  const lista = Boolean(r && cuentas.data);
  useEffect(() => { document.querySelector('.ficha-tarjeta[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [id, lista]);
  if (!r || !cuentas.data) return <Carga error={error ?? cuentas.error} />;
  const cerrar = () => setAbrir(null);
  const ruta = (x?: number | string, m = mes) => `/tarjetas${x ? `/${x}` : ''}?mes=${m}`;
  const gasto = (x: number | null | undefined, m = mes) => r.filas.filter((f) => f.mes === m && (x === undefined || f.cuenta_id === x)).reduce((t, f) => ({ gasto: t.gasto + f.gasto, cantidad: t.cantidad + f.cantidad }), { gasto: 0, cantidad: 0 });
  const c = cuentas.data.find((x) => String(x.id) === id);
  const efectivo = cuentas.data.find((x) => x.tipo === 'efectivo');
  const orden = ['credito', 'debito', 'cuenta', 'sinpe'];
  const tarjetas = cuentas.data.filter((x) => x.tipo !== 'efectivo' && (x.activo || x === c || gasto(x.id).gasto > 0)).sort((a, b) => b.activo - a.activo || orden.indexOf(a.tipo) - orden.indexOf(b.tipo));
  const ver = c?.id;
  const actual = gasto(ver);
  const previo = gasto(ver, sumarMeses(mes, -1));
  const cambio = actual.gasto - previo.gasto;
  const credito = c != null && esCredito(c);
  const debe = c?.saldo == null ? null : -c.saldo;
  const juntar = <T extends { cuenta_id: number | null; gasto: number; cantidad: number }, K>(filas: T[], clave: (f: T) => K) => [...Map.groupBy(filas.filter((f) => ver === undefined || f.cuenta_id === ver), clave)].map(([k, l]) => ({ k, gasto: l.reduce((t, f) => t + f.gasto, 0), cantidad: l.reduce((t, f) => t + f.cantidad, 0) })).sort((a, b) => b.gasto - a.gasto);
  const porCategoria = juntar(r.categorias, (f) => f.categoria_id);
  const porComercio = juntar(r.comercios, (f) => f.comercio).slice(0, 7);
  const sinIndicar = gasto(null);
  const ficha = (x: Cuenta) => { const g = gasto(x.id); const I = ICONO_CUENTA[x.tipo]; return (
    <Link key={x.id} to={ruta(x.id)} className="ficha-tarjeta" data-color={x.color} data-clara={x.tipo === 'efectivo' || undefined} data-inactiva={!x.activo || undefined} aria-current={x.id === ver || undefined}>
      <span><b>{x.nombre}</b><I size={19} aria-hidden /></span><small>{x.tipo === 'efectivo' ? 'Lo que pagó en efectivo' : detalle(x)}</small><span className="sale"><Dinero v={g.gasto} /></span><small>{g.cantidad ? compras(g.cantidad) : 'Sin compras este mes'}</small></Link>); };
  const transferencia: Partial<Movimiento> = credito
    ? { tipo: 'transferencia', cuenta_destino_id: c.id, cuenta_id: cuentas.data.find((x) => x.activo && (x.tipo === 'debito' || x.tipo === 'cuenta'))?.id ?? null, monto: Math.max(debe ?? 0, 0), comercio: `Pago de ${c.nombre}` }
    : { tipo: 'transferencia', cuenta_id: c?.id ?? null };
  return (
    <>
      <Encabezado titulo="Tarjetas" bajada="Escoja una para ver qué está saliendo de ella."><MesNav mes={mes} ir={(m) => navegar(ruta(id, m), { replace: true })} hasta={hoy().slice(0, 7)} /><button type="button" className="boton primario" onClick={() => setAbrir('nueva')}><Plus size={17} aria-hidden />Agregar tarjeta</button></Encabezado>
      <nav className="fichas-tarjeta" aria-label="Tarjetas y formas de pago">
        <Link to={ruta()} className="ficha-tarjeta" data-clara aria-current={!c || undefined}><span><b>Todas</b><Wallet size={19} aria-hidden /></span><small>Tarjetas, cuentas y efectivo</small><span className="sale"><Dinero v={gasto(undefined).gasto} /></span><small>{compras(gasto(undefined).cantidad)}</small></Link>
        {tarjetas.map(ficha)}{efectivo && ficha(efectivo)}
      </nav>
      <div className="seccion-alto"><h2 className="grande">{c ? c.nombre : 'Todo lo que salió'}</h2>
        {c && c.tipo !== 'efectivo' ? <div className="acciones"><button type="button" className="boton chico" onClick={() => setAbrir('editar')}><Pencil size={14} aria-hidden />Editar</button><button type="button" className="boton chico" onClick={() => setAbrir('saldo')}>{c.saldo == null ? 'Llevar el saldo' : 'Corregir saldo'}</button><button type="button" className="boton chico" onClick={() => setAbrir('transferir')}><ArrowLeftRight size={14} aria-hidden />{credito ? 'Pagar tarjeta' : 'Transferir'}</button></div>
          : c && <button type="button" className="boton chico" onClick={() => setAbrir('anotar')}><Plus size={14} aria-hidden />Anotar pago en efectivo</button>}</div>
      <div className="kpis">
        <div data-tono="heroe"><span className="rot">Salió en {nombreMes(mes, false)}</span><span className="valor"><Dinero v={actual.gasto} /></span><small>{compras(actual.cantidad)}{!c && sinIndicar.gasto > 0 && <>, <Dinero v={sinIndicar.gasto} /> sin forma de pago</>}</small></div>
        <div data-tono="info"><span className="rot">El mes anterior</span><span className="valor"><Dinero v={previo.gasto} /></span><small>{cambio === 0 ? 'Igual que este mes' : <>Este mes lleva <Dinero v={Math.abs(cambio)} /> {cambio > 0 ? 'más' : 'menos'}</>}</small></div>
        {c && debe != null && <div data-tono={credito ? 'sale' : 'entra'}><span className="rot">{credito ? (debe < 0 ? 'Saldo a favor' : 'Debe') : 'Disponible'}</span><span className="valor"><Dinero v={credito ? Math.abs(debe) : -debe} tono={!credito && debe > 0 ? 'negativo' : undefined} /></span>{credito && c.limite > 0 && <Barra valor={Math.max(debe, 0)} total={c.limite} tono={debe > c.limite * 0.8 ? 'negativo' : 'primario'} />}<small>{credito && c.limite > 0 ? <>Le quedan <Dinero v={c.limite - debe} /> del límite</> : `Definido el ${fechaCorta(c.saldo_fecha)}`}</small></div>}
        {c && credito && (c.dia_corte > 0 || c.dia_pago > 0) && <div data-tono="ahorro"><span className="rot">{c.dia_pago ? 'Próximo pago' : 'Próximo corte'}</span><span className="valor">{fechaCorta(proxima(c.dia_pago || c.dia_corte))}</span><small>{c.dia_pago > 0 && c.dia_corte > 0 ? `Corta el ${fechaCorta(proxima(c.dia_corte))}` : ''}</small></div>}
      </div>
      <div className="dos iguales">
        <section className="panel"><h2>En qué se fue</h2>{porCategoria.length === 0 ? <Vacio titulo="Sin compras este mes" /> : porCategoria.slice(0, 8).map((x) => { const cat = categorias.data?.find((y) => y.id === x.k); return (
          <div key={x.k ?? 0} className="medida con-icono"><IconoCategoria c={cat} /><div><Link to={`/movimientos?mes=${mes}&categoria=${x.k ?? 'sin'}${c ? `&cuenta=${c.id}` : ''}`}>{cat?.nombre ?? 'Sin categoría'}</Link><span><Dinero v={x.gasto} /> <small>{Math.round(x.gasto / Math.max(actual.gasto, 1) * 100)} %</small></span><Barra valor={x.gasto} total={porCategoria[0]!.gasto} color={cat?.color ?? 0} /></div></div>); })}</section>
        <div className="pila">
          <section className="panel"><h2>Dónde gastó más</h2>{porComercio.length === 0 ? <Vacio titulo="Sin compras este mes" /> : <ul className="lista">{porComercio.map((x) => <li key={x.k}><span className="crece"><b>{x.k || 'Sin descripción'}</b><small>{compras(x.cantidad)}</small></span><Dinero v={x.gasto} /></li>)}</ul>}</section>
          {r.meses.some((m) => gasto(ver, m).gasto > 0) && <section className="panel"><h2>Últimos seis meses</h2><Columnas alto={180} series={[{ clave: 'gasto', nombre: 'Gasto', color: c?.color || 6 }]} datos={r.meses.map((m) => ({ mes: m, gasto: gasto(ver, m).gasto }))} /></section>}
        </div>
      </div>
      <div className="seccion-alto"><h2>{c ? 'Movimientos' : 'Compras'} de {nombreMes(mes, false)}</h2>{movs.data && movs.data.paginas > 1 && <Link to={`/movimientos?mes=${mes}${c ? `&cuenta=${c.id}` : '&tipo=gasto'}`} className="suave">Ver los {movs.data.cantidad}</Link>}</div>
      <section className="panel tablero">{movs.data ? <TablaMovimientos filas={movs.data.filas} vacio="Sin movimientos en este mes" /> : <Carga error={movs.error} />}</section>
      {abrir === 'nueva' && <EditorCuenta cerrar={cerrar} />}
      {abrir === 'editar' && c && <EditorCuenta c={c} cerrar={cerrar} />}
      {abrir === 'saldo' && c && <AjustarSaldo c={c} cerrar={cerrar} />}
      {abrir === 'transferir' && <EditorMovimiento titulo={credito ? `Pagar ${c.nombre}` : 'Transferir'} inicial={transferencia} cerrar={cerrar} />}
      {abrir === 'anotar' && c && <EditorMovimiento titulo="Anotar pago en efectivo" inicial={{ tipo: 'gasto', cuenta_id: c.id }} cerrar={cerrar} />}
    </>
  );
}
