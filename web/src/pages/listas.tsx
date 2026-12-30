import { Fragment, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Check, ChevronLeft, ClipboardList, Copy, Ellipsis, FileText, MapPin, Minus, Pencil, Plus, ShoppingBasket, Tag, Trash2 } from 'lucide-react';
import { fechaCorta, hoy, mesDe, nombreMes, sumarDias } from '../../../shared/fechas.ts';
import { formatoDinero } from '../../../shared/dinero.ts';
import { consultas, usar, usarAccion } from '../api.ts';
import { SIN_ASIGNAR, camposDestino, cambioDestino, cuerpoDestino, destinoInicial, usarDestinos, type Destino } from '../destino.ts';
import { leerRenglones, mismoArticulo, SECCIONES, seccionDe, UNIDADES, type Renglon } from '../../../shared/compras.ts';
import { cuantoDe, lugarDe, totalDe, type Articulo, type Lista } from '../lista.ts';
import type { Categoria, CompraWallet, Cuenta, Movimiento } from '../tipos.ts';
import { CompartirPdf } from '../ui/compartir-pdf.tsx';
import { avisar } from '../ui/avisos.ts';
import { Borrar } from '../ui/borrar.tsx';
import { Acciones, Barra, CampoMonto, CampoSugerido, MesNav, Carga, Dinero, efectivoDe, Encabezado, formasDePago, Formulario, Vacio, Ventana, type Valores } from '../ui/base.tsx';

interface Conocido { nombre: string; unidad: string; precio: number; lugar: string; fecha: string }
interface Detalle { lista: Lista; articulos: Articulo[]; conocidos: Conocido[]; precios: Conocido[]; frecuentes: { nombre: string; unidad: string; veces: number }[]; lugares: string[]; partida: { mes: string; nombre: string; planeado: number; real: number } | null }

/** Destino guardado de la lista. Si su mes ya se cerró, busca la misma línea en el siguiente presupuesto abierto. */
function destinoDeLista(d: Destino[], l: Lista, linea?: string): Valores {
  if (!l.mes) return { presupuesto: 'no', linea: null, categoria_id: l.categoria_id };
  if (d.some((x) => x.mes === l.mes)) return destinoInicial(d, { fecha: hoy(), mes: l.mes, partida_id: l.partida_id, categoria_id: l.categoria_id });
  const otro = destinoInicial(d, { fecha: hoy(), categoria_id: l.categoria_id });
  const igual = d.find((x) => x.mes === otro.presupuesto)?.partidas.find((p) => p.nombre === linea);
  return { ...otro, linea: igual?.id ?? (l.partida_id ? null : 'extra') };
}

function EditorLista({ l, linea, partida, periodo, cerrar }: { l?: Lista; linea?: string; partida?: number; periodo?: string; cerrar: () => void }) {
  const destinos = usarDestinos();
  const categorias = usar<Categoria[]>('/categorias');
  const lugares = usar<{ usados: string[] }>(`/listas/lugares?mes=${mesDe(hoy())}`);
  const accion = usarAccion();
  const navegar = useNavigate();
  if (!destinos.data || !categorias.data || !lugares.data) return <Ventana titulo="Lista de compras" cerrar={cerrar}><Carga error={destinos.error ?? categorias.error ?? lugares.error} /></Ventana>;
  const d = destinos.data;
  const pedida = d.flatMap((x) => x.partidas.map((p) => ({ mes: x.mes, p }))).find((x) => x.p.id === partida);
  const donde = l ? destinoDeLista(d, l, linea) : pedida ? destinoInicial(d, { fecha: hoy(), mes: pedida.mes, partida_id: pedida.p.id }) : SIN_ASIGNAR;
  return (
    <Ventana titulo={l ? 'Editar lista' : 'Nueva lista de compras'} cerrar={cerrar}>
      <Formulario boton={l ? 'Guardar cambios' : 'Crear lista'} cerrar={cerrar} ocupado={accion.isPending}
        inicial={{ nombre: l?.nombre ?? '', lugar: l?.lugar ?? '', periodo: l?.periodo || periodo || mesDe(hoy()), ...donde }} alCambiar={cambioDestino(d)}
        campos={[{ n: 'nombre', e: 'Nombre', t: 'texto', max: 80, ayuda: 'Por ejemplo: súper de la quincena.' }, { n: 'lugar', e: 'Dónde va a comprar', t: 'texto', opcional: true, max: 80, sugerencias: lugares.data.usados },
          ...camposDestino(d, categorias.data), { n: 'periodo', e: 'Mes de la lista', t: 'mes', si: (v) => v.presupuesto === 'no' }]}
        guardar={(v) => accion.mutate({ ruta: l ? `/listas/${l.id}` : '/listas', metodo: l ? 'PUT' : 'POST', cuerpo: { nombre: v.nombre, lugar: v.lugar, periodo: v.periodo || null, ...cuerpoDestino(v) }, listo: l ? 'Lista actualizada' : undefined }, { onSuccess: (r) => { cerrar(); if (!l) navegar(`/listas/${r.id as number}`); } })} />
    </Ventana>
  );
}

const BorrarLista = ({ l, cerrar, despues }: { l: Lista; cerrar: () => void; despues?: () => void }) => <Borrar que="lista" ruta={`/listas/${l.id}`} listo="Lista borrada" cerrar={cerrar} despues={despues}>Se borrará “{l.nombre}” con sus artículos. {l.cerrada && 'El gasto registrado se conserva.'}</Borrar>;

function Todas() {
  const { data, error } = usar<Lista[]>('/listas');
  const [q, setQ] = useSearchParams();
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.get('mes') ?? '') ? q.get('mes')! : mesDe(hoy());
  const resumen = usar<{ lugares: { lugar: string; total: number }[] }>(`/listas/lugares?mes=${mes}`);
  const [nueva, setNueva] = useState(q.has('nueva'));
  const [borrar, setBorrar] = useState<Lista | null>(null);
  const accion = usarAccion();
  const navegar = useNavigate();
  if (!data) return <Carga error={error} />;
  const delMes = data.filter((l) => l.periodo === mes);
  const abiertas = delMes.filter((l) => !l.cerrada);
  const compradas = delMes.filter((l) => l.cerrada);
  const otras = data.filter((l) => !l.cerrada && l.periodo !== mes);
  const gastado = compradas.reduce((t, l) => t + l.total, 0);
  const lugares = resumen.data?.lugares ?? [];
  const tarjetas = (lista: Lista[], conMes = false) => <div className="rejilla">{lista.map((l) => (
    <article key={l.id} className="panel lista-tarjeta">
      <div className="panel-alto"><h2><span className="ficha" data-color={3} aria-hidden><ShoppingBasket size={17} /></span><Link className="cubre" to={`/listas/${l.id}`}>{l.nombre}</Link></h2></div><small>{[conMes && nombreMes(l.periodo), l.lugar, lugarDe(l)].filter(Boolean).join(', ')}</small>
      <span className="cifra">{l.echados ? <Dinero v={l.canasto} /> : l.articulos}</span><small>{l.echados ? 'en el canasto' : l.articulos === 1 ? 'artículo por comprar' : 'artículos por comprar'}</small>
      <Barra valor={l.echados} total={l.articulos} /><small>{l.articulos === 0 ? 'Todavía sin artículos' : `${l.echados} de ${l.articulos} artículos echados`}{l.estimado > l.canasto && <>. En total, unos <Dinero v={l.estimado} /></>}</small>
      <Acciones nombre={l.nombre} borrar={() => setBorrar(l)}><Link className="boton chico primario" to={`/listas/${l.id}`}>Abrir lista</Link></Acciones>
    </article>))}</div>;
  return (
    <>
      <Encabezado titulo="Listas de compras" bajada="Ármela en casa, márquela en el súper con lo que le costó y, al pagar, cárguela al presupuesto que quiera o a ninguno."><button type="button" className="boton primario" onClick={() => setNueva(true)}><Plus size={17} aria-hidden />Nueva lista</button></Encabezado>
      <div className="barra-filtros"><MesNav mes={mes} ir={(m) => setQ({ mes: m }, { replace: true })} />{compradas.length > 0 && <span className="suave">{compradas.length} {compradas.length === 1 ? 'compra' : 'compras'}, <b><Dinero v={gastado} /></b></span>}</div>
      {abiertas.length === 0 && compradas.length === 0 && <section className="panel"><Vacio titulo={`Sin listas en ${nombreMes(mes)}`} accion={<button type="button" className="boton primario" onClick={() => setNueva(true)}>Crear una lista</button>}>Puede tener varias a la vez, una por tienda o por ocasión.</Vacio></section>}
      {abiertas.length > 0 && tarjetas(abiertas)}
      {gastado > 0 && lugares.some((x) => x.lugar) && <section className="panel"><h2>Dónde compró</h2>{lugares.map((x) => <div key={x.lugar} className="medida"><div><span>{x.lugar || 'Sin indicar'}</span><span><b><Dinero v={x.total} /></b></span></div><Barra valor={x.total} total={lugares[0]!.total} tono="primario" /></div>)}</section>}
      {compradas.length > 0 && <section className="panel"><h2>Compradas</h2><ul className="lista">{compradas.map((l) => (
        <li key={l.id}><span className="ficha" data-color={3} aria-hidden><Check size={16} /></span><Link className="crece sin-estilo" to={`/listas/${l.id}`}><b>{l.nombre}</b><small>{[fechaCorta(l.cerrada), l.lugar, l.lugar ? '' : lugarDe(l).toLowerCase()].filter(Boolean).join(', ')}</small></Link><Dinero v={l.total} />
          <button type="button" className="boton chico" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: `/listas/${l.id}/copiar`, listo: 'Lista copiada' }, { onSuccess: (r) => navegar(`/listas/${r.id as number}`) })}><Copy size={14} aria-hidden />Usar de nuevo</button><Acciones nombre={l.nombre} borrar={() => setBorrar(l)} /></li>))}</ul></section>}
      {otras.length > 0 && <><h2>Pendientes de otros meses</h2>{tarjetas(otras, true)}</>}
      {borrar && <BorrarLista l={borrar} cerrar={() => setBorrar(null)} />}
      {nueva && <EditorLista periodo={mes} partida={Number(q.get('nueva')) || undefined} cerrar={() => { setNueva(false); if (q.has('nueva')) setQ({}, { replace: true }); }} />}
    </>
  );
}

/** El precio se guarda al salir del campo. */
function Precio({ a, guardar }: { a: Articulo; guardar: (precio: number) => void }) {
  const [v, setV] = useState(a.precio);
  const [previo, setPrevio] = useState(a.precio);
  if (previo !== a.precio) { setPrevio(a.precio); setV(a.precio); }
  return <span className="monto-caja" onBlur={() => { if (v !== a.precio) guardar(v); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); }}><label className="oculto" htmlFor={`p${a.id}`}>Precio de {a.nombre}</label><CampoMonto id={`p${a.id}`} valor={v} cambiar={setV} /></span>;
}

function Pagar({ d, cerrar }: { d: Detalle; cerrar: () => void }) {
  const { lista: l, partida } = d;
  const destinos = usarDestinos();
  const wallet = usar<CompraWallet[]>('/wallet?estado=pendiente');
  const categorias = usar<Categoria[]>('/categorias');
  const cuentas = usar<Cuenta[]>('/cuentas');
  const recientes = usar<{ filas: Movimiento[] }>('/movimientos?tipo=gasto');
  const accion = usarAccion();
  const navegar = useNavigate();
  if (!destinos.data || !categorias.data || !cuentas.data || !recientes.data || !wallet.data) return <Ventana titulo="Terminar compra" cerrar={cerrar}><Carga error={destinos.error ?? categorias.error ?? cuentas.error ?? recientes.error ?? wallet.error} /></Ventana>;
  const lugares = destinos.data;
  const reciente = (x: { fecha: string }) => x.fecha >= sumarDias(hoy(), -3);
  const llegadas = [
    ...wallet.data.filter((w) => w.tipo === 'gasto' && reciente(w)).map((w) => ({ k: `w${w.id}`, x: w })),
    ...recientes.data.filas.filter((m) => m.origen !== 'presupuesto' && !m.partida_id && reciente(m)).map((m) => ({ k: `m${m.id}`, x: m }))];
  const faltan = l.articulos - l.echados;
  const nuevo = (v: Valores) => !v.compra;
  const elegida = (v: Valores) => lugares.flatMap((x) => x.partidas).find((p) => p.id === v.linea);
  return (
    <Ventana titulo="Terminar compra" cerrar={cerrar}>
      <Formulario boton="Registrar gasto" cerrar={cerrar} ocupado={accion.isPending}
        inicial={{ compra: null, monto: l.canasto || l.estimado, comercio: l.lugar, cuenta_id: efectivoDe(cuentas.data), fecha: hoy(), ...destinoDeLista(lugares, l, partida?.nombre), completo: false, pasar_pendientes: faltan > 0 }} alCambiar={cambioDestino(lugares)}
        campos={[
          { n: 'compra', e: '¿Ya llegó desde Wallet?', t: 'lista', opcional: true, si: () => llegadas.length > 0, ayuda: 'Escójala si la compra ya aparece, para no contarla dos veces.', op: [['', 'No, anotar un gasto nuevo'], ...llegadas.map(({ k, x }): [string, string] => [k, `${formatoDinero(x.monto, x.moneda)} en ${x.comercio || 'sin descripción'}, ${fechaCorta(x.fecha)}`])] },
          { n: 'monto', e: 'Cuánto pagó en total', t: 'monto', grande: true, si: nuevo, ayuda: 'Corríjalo si la factura salió distinta.' },
          { n: 'comercio', e: 'Dónde compró', t: 'texto', opcional: true, sugerencias: d.lugares, ayuda: 'Lo que compró en otro lugar se cambia en cada artículo.' },
          { n: 'cuenta_id', e: 'Pagado con', t: 'lista', opcional: true, media: true, op: formasDePago(cuentas.data), si: nuevo }, { n: 'fecha', e: 'Fecha', t: 'fecha', media: true, si: nuevo },
          ...camposDestino(lugares, categorias.data),
          { n: 'completo', e: 'Con esto queda completa esa línea', t: 'si', ayuda: 'Apáguelo si todavía va a comprar más con ese monto.', si: (v) => v.presupuesto !== 'no' && elegida(v)?.sobre === false },
          { n: 'pasar_pendientes', e: `Pasar ${faltan === 1 ? 'el artículo que faltó' : `los ${faltan} artículos que faltaron`} a otra lista`, t: 'si', si: () => faltan > 0 },
        ]}
        guardar={(v) => accion.mutate({ ruta: `/listas/${l.id}/pagar`, listo: 'Compra registrada', cuerpo: { ...(typeof v.compra === 'string' ? { [v.compra.startsWith('w') ? 'wallet_id' : 'movimiento_id']: Number(v.compra.slice(1)) } : {}), monto: v.monto, comercio: v.comercio, cuenta_id: v.cuenta_id, fecha: v.fecha, ...cuerpoDestino(v), completo: Boolean(v.completo), pasar_pendientes: Boolean(v.pasar_pendientes) } }, { onSuccess: () => navegar('/listas') })} />
    </Ventana>
  );
}

/** Para copiar una lista que ya tiene escrita, por ejemplo en un mensaje. */
function Varios({ cerrar, agregar, ocupado }: { cerrar: () => void; agregar: (r: Renglon[]) => void; ocupado: boolean }) {
  const [texto, setTexto] = useState('');
  const leidos = leerRenglones(texto).slice(0, 100);
  return (
    <Ventana titulo="Agregar varios" cerrar={cerrar}>
      <div className="campo"><label htmlFor="varios">Uno por línea, o separados por coma</label><textarea id="varios" rows={8} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={'2 kg de arroz\nLeche x6\nPan'} /></div>
      {leidos.length > 0 && <p className="suave">{leidos.map((x) => (x.cantidad === 1 && !x.unidad ? x.nombre : `${x.nombre} (${cuantoDe(x.cantidad, x.unidad)})`)).join(', ')}</p>}
      <div className="acciones"><button type="button" className="boton primario" disabled={!leidos.length || ocupado} onClick={() => agregar(leidos)}>{leidos.length > 1 ? `Agregar ${leidos.length} artículos` : 'Agregar'}</button><button type="button" className="boton" onClick={cerrar}>Cancelar</button></div>
    </Ventana>
  );
}

/** Un artículo solo guarda su lugar si es distinto al de la lista. */
const propio = (lugar: string, deLista: string) => (lugar.trim().toLowerCase() === deLista.trim().toLowerCase() ? '' : lugar.trim());
/** En la tienda: cuánto llevó y cuánto le costó. Se puede dar por pieza o por el total de la etiqueta. */
function Comprar({ a, lugar, lugares, antes, precios, cerrar, guardar }: { a: Articulo; lugar: string; lugares: string[]; antes?: Conocido; precios: Conocido[]; cerrar: () => void; guardar: (x: Partial<Articulo>) => void }) {
  return (
    <Ventana titulo={`Lo compré: ${a.nombre}`} cerrar={cerrar}>
      <Formulario boton="Echar al canasto" cerrar={cerrar} inicial={{ cantidad: a.cantidad, forma: 'unidad', costo: a.precio, lugar: a.lugar || lugar }}
        alCambiar={(v, n) => (n !== 'forma' ? v : { ...v, costo: v.forma === 'total' ? Math.round((v.costo as number) * Number(v.cantidad)) : Math.round((v.costo as number) / (Number(v.cantidad) || 1)) })}
        campos={[{ n: 'cantidad', e: a.unidad ? `Cuánto compró (${a.unidad})` : 'Cuánto compró', t: 'numero', paso: 0.001, ayuda: 'Unidades o peso, por ejemplo 2 o 1,5.' },
          { n: 'forma', e: 'El precio que va a poner es', t: 'segmento', op: [['unidad', a.unidad ? `Por ${a.unidad}` : 'De cada uno'], ['total', 'De todo']] }, { n: 'costo', e: 'Cuánto le costó', t: 'monto', grande: true, opcional: true, ayuda: antes && <>La última vez pagó <Dinero v={antes.precio} />{antes.lugar && ` en ${antes.lugar}`}{antes.fecha && `, el ${fechaCorta(antes.fecha)}`}.</> },
          { n: 'lugar', e: 'Dónde lo compró', t: 'texto', opcional: true, max: 80, sugerencias: lugares }]}
        extra={(v) => (v.forma === 'unidad' && Number(v.cantidad) !== 1 && Number(v.costo) > 0 ? <p className="suave">En total: <b><Dinero v={Math.round(Number(v.cantidad) * Number(v.costo))} /></b></p> : precios.length > 1 ? <p className="suave">Últimos precios: {precios.map((p, i) => <span key={p.lugar}>{i > 0 && ', '}{p.lugar} <b><Dinero v={p.precio} /></b></span>)}.</p> : null)}
        guardar={(v) => {
          const cantidad = Number(v.cantidad) || 1;
          const costo = Number(v.costo);
          guardar({ en_canasto: 1, cantidad, lugar: propio(v.lugar as string, lugar), ...(v.forma === 'total' ? { costo, precio: Math.round(costo / cantidad) } : { costo: null, precio: costo }) });
        }} />
    </Ventana>
  );
}

function Una({ id }: { id: string }) {
  const clave = [`/listas/${id}`];
  const { data, error } = usar<Detalle>(clave[0]!);
  const accion = usarAccion();
  const navegar = useNavigate();
  const entrada = useRef<HTMLInputElement>(null);
  const [nombre, setNombre] = useState('');
  const [abrir, setAbrir] = useState<'editar' | 'pagar' | 'borrar' | 'lugar' | 'varios' | null>(null);
  const [articulo, setArticulo] = useState<Articulo | null>(null);
  const [quitar, setQuitar] = useState<Articulo | null>(null);
  const [comprar, setComprar] = useState<Articulo | null>(null);
  const [pdf, setPdf] = useState(false);
  if (!data) return <Carga error={error} />;
  const { lista: l, articulos, conocidos, lugares, precios, frecuentes, partida } = data;
  const cerrada = Boolean(l.cerrada);
  const canasto = articulos.reduce((t, a) => t + (a.en_canasto ? totalDe(a) : 0), 0);
  const estimado = articulos.reduce((t, a) => t + totalDe(a), 0);
  const disponible = partida ? partida.planeado - partida.real : null;
  const resto = disponible == null ? null : disponible - canasto;
  const faltan = articulos.filter((a) => !a.en_canasto).length;
  const sinPrecio = articulos.filter((a) => !totalDe(a)).length;

  /** Se ve al instante y se guarda detrás: en el súper la conexión puede ser lenta. */
  const cambiar = (a: Articulo, parche: Partial<Articulo>) => {
    // El costo total anotado deja de valer si cambia la cantidad o el precio.
    if (!('costo' in parche) && ('cantidad' in parche || 'precio' in parche)) parche = { ...parche, costo: null };
    const nuevo = { ...a, ...parche };
    consultas.setQueryData<Detalle>(clave, (d) => d && { ...d, articulos: d.articulos.map((x) => (x.id === a.id ? { ...x, ...parche } : x)) });
    accion.mutate({ ruta: `/listas/${l.id}/articulos/${a.id}`, metodo: 'PUT', cuerpo: { nombre: nuevo.nombre, cantidad: nuevo.cantidad, precio: nuevo.precio, costo: nuevo.costo, en_canasto: Boolean(nuevo.en_canasto), lugar: nuevo.lugar, seccion: nuevo.seccion, unidad: nuevo.unidad, nota: nuevo.nota } }, { onError: () => void consultas.invalidateQueries({ queryKey: clave }) });
  };
  const echar = (a: Articulo) => (a.en_canasto ? cambiar(a, { en_canasto: 0, costo: null }) : setComprar(a));
  /** Al armar la lista no se pide precio: el servidor pone el de la última vez para estimar el total. */
  const agregar = (lista: Renglon[], luego: () => void) => accion.mutate({ ruta: `/listas/${l.id}/varios`, cuerpo: { articulos: lista } }, { onSuccess: (r) => { luego(); if (Number(r.sumados)) avisar(Number(r.sumados) === 1 ? 'Ya estaba en la lista: se sumó la cantidad' : `${Number(r.sumados)} ya estaban: se sumó la cantidad`); } });
  const agregarEscrito = (e: FormEvent) => {
    e.preventDefault();
    const lista = leerRenglones(nombre);
    if (!lista.length) return avisar('Escriba el nombre del artículo.', 'error');
    agregar(lista, () => { setNombre(''); entrada.current?.focus(); });
  };
  const deArticulo = <T extends { nombre: string; unidad: string }>(lista: T[], a: Articulo) => lista.filter((x) => x.unidad === a.unidad && mismoArticulo(x.nombre, a.nombre));
  /** Otro lugar donde la última vez salió más barato que en el de esta lista. */
  const masBarato = (a: Articulo) => {
    const suyos = deArticulo(precios, a).sort((x, y) => x.precio - y.precio);
    const aqui = suyos.find((x) => x.lugar.toLowerCase() === (a.lugar || l.lugar).toLowerCase());
    return suyos.length > 1 && suyos[0] !== aqui && (!aqui || suyos[0]!.precio < aqui.precio) ? suyos[0] : undefined;
  };
  const sugeridos = cerrada ? [] : frecuentes.filter((f) => !articulos.some((a) => mismoArticulo(a.nombre, f.nombre))).slice(0, 10);
  const enOrden = (filas: Articulo[]) => SECCIONES.flatMap((s) => filas.filter((a) => a.seccion === s));
  const grupo = (titulo: string, filas: Articulo[], total?: number) => filas.length > 0 && (
    <section className="panel tablero"><div className="art-alto"><h2>{titulo} ({filas.length})</h2>{total != null && <span><Dinero v={total} /></span>}</div>
      {(total == null ? enOrden(filas) : filas).map((a, i, todos) => { const mejor = !a.en_canasto && !cerrada ? masBarato(a) : undefined; return (<Fragment key={a.id}>
        {total == null && a.seccion !== todos[i - 1]?.seccion && <h3 className="pasillo">{a.seccion}</h3>}
        <div className="art" data-echado={a.en_canasto || undefined} data-simple={!a.en_canasto || undefined} data-cerrada={cerrada || undefined}>
          <button type="button" className="echar" aria-pressed={Boolean(a.en_canasto)} disabled={cerrada} aria-label={a.en_canasto ? `Sacar ${a.nombre} del canasto` : `Ya compré ${a.nombre}`} onClick={() => echar(a)}><Check size={19} strokeWidth={3} /></button>
          <button type="button" className="sin-estilo" onClick={() => setArticulo(a)}><b>{a.nombre}</b> <Pencil size={13} className="lapiz" aria-label={cerrada ? 'Cambiar dónde lo compró' : 'Editar'} />{a.nota && <small>{a.nota}</small>}{a.lugar && <small><MapPin size={12} aria-hidden /> {a.lugar}</small>}{mejor && <small className="mejor"><Tag size={12} aria-hidden /> Más barato en {mejor.lugar}: <Dinero v={mejor.precio} /></small>}</button>
          {cerrada ? <small>{cuantoDe(a.cantidad, a.unidad)}{a.precio > 0 && !a.unidad && ' ×'}</small> : <span className="art-controles"><span className="cantidad"><button type="button" className="icono" disabled={a.cantidad <= 1} aria-label={`Menos ${a.nombre}`} onClick={() => cambiar(a, { cantidad: Math.max(1, a.cantidad - 1) })}><Minus size={15} /></button><span>{cuantoDe(a.cantidad, a.unidad)}</span><button type="button" className="icono" aria-label={`Más ${a.nombre}`} onClick={() => cambiar(a, { cantidad: a.cantidad + 1 })}><Plus size={15} /></button></span><Acciones iconos nombre={a.nombre} borrar={() => setQuitar(a)} /></span>}
          {Boolean(a.en_canasto) && <>{cerrada ? <Dinero v={a.precio} /> : <Precio a={a} guardar={(p) => cambiar(a, { precio: p })} />}<Dinero v={totalDe(a)} /></>}
        </div></Fragment>); })}
    </section>
  );
  return (
    <>
      <Link to="/listas" className="volver"><ChevronLeft size={16} aria-hidden />Listas de compras</Link>
      <Encabezado titulo={l.nombre} bajada={cerrada ? `Comprada el ${fechaCorta(l.cerrada)}${l.lugar && ` en ${l.lugar}`}` : partida ? `Se carga a ${partida.nombre}, ${nombreMes(partida.mes)}` : l.mes ? `Gasto extra de ${nombreMes(l.mes)}` : `Lista de ${nombreMes(l.periodo)}, sin presupuesto`}>
        {!cerrada && <button type="button" className="boton primario" disabled={articulos.length === 0} onClick={() => setAbrir('pagar')}>Terminar compra</button>}
        {articulos.length > 0 && <button type="button" className="boton" onClick={() => setPdf(true)}><FileText size={17} aria-hidden />PDF</button>}
        <details className="menu"><summary className="boton"><Ellipsis size={17} aria-hidden />Opciones</summary><div>
          {!cerrada && <button type="button" onClick={() => setAbrir('editar')}>Cambiar nombre o presupuesto</button>}
          <button type="button" onClick={() => setAbrir('lugar')}>{l.lugar ? 'Cambiar dónde compró' : 'Indicar dónde compró'}</button>
          <button type="button" onClick={() => accion.mutate({ ruta: `/listas/${l.id}/copiar`, listo: 'Lista copiada' }, { onSuccess: (r) => navegar(`/listas/${r.id as number}`) })}>Hacer una copia</button>
          {cerrada && <button type="button" onClick={() => accion.mutate({ ruta: `/listas/${l.id}/abrir`, listo: 'Lista abierta de nuevo' })}>Abrir de nuevo{l.propio ? ' y quitar el gasto' : ''}</button>}
          <button type="button" className="texto-peligro" onClick={() => setAbrir('borrar')}>Borrar lista</button></div></details>
      </Encabezado>
      <section className="canasto" data-pasado={(resto != null && resto < 0 && !cerrada) || undefined} aria-label="Resumen de la compra">
        {cerrada ? <div><span><small>Pagado</small><b><Dinero v={l.total} /></b></span><span><small>Según la lista</small><b><Dinero v={canasto} /></b></span></div> : <>
          <div><span><small>En el canasto</small><b><Dinero v={canasto} /></b></span>
            {resto != null ? <span><small>{resto < 0 ? 'Se pasó del presupuesto por' : 'Le quedan del presupuesto'}</small><b><Dinero v={Math.abs(resto)} /></b></span> : <span><small>Faltan</small><b>{faltan} {faltan === 1 ? 'artículo' : 'artículos'}</b></span>}</div>
          {disponible != null && disponible > 0 ? <Barra valor={canasto} total={disponible} /> : <Barra valor={articulos.length - faltan} total={articulos.length} />}
          <small>{articulos.length - faltan} de {articulos.length} artículos{estimado > canasto && <>. Toda la lista, unos <b className="en-linea"><Dinero v={estimado} /></b> según lo que pagó antes</>}{sinPrecio > 0 && `. ${sinPrecio} sin precio`}</small>
          {disponible != null && canasto <= disponible && estimado > disponible && <small>Si compra todo, se pasaría del presupuesto por <Dinero v={estimado - disponible} />.</small>}</>}
      </section>
      {!cerrada && (
        <section className="panel"><form className="agregar" onSubmit={agregarEscrito}>
          <div className="campo"><label htmlFor="art-nombre">Artículo</label><CampoSugerido ref={entrada} id="art-nombre" required maxLength={300} placeholder="2 kg de arroz, leche x6, pan" valor={nombre} cambiar={setNombre} sugerencias={conocidos.map((x) => x.nombre)} /></div>
          <button type="submit" className="boton primario" disabled={accion.isPending} aria-label="Agregar a la lista"><Plus size={17} aria-hidden />Agregar</button>
          <button type="button" className="boton" onClick={() => setAbrir('varios')}><ClipboardList size={17} aria-hidden />Pegar una lista</button>
        </form>
        {sugeridos.length > 0 && <div className="sugeridos"><small>Lo que suele comprar</small><div>{sugeridos.map((f) => <button key={f.nombre} type="button" className="boton chico" disabled={accion.isPending} onClick={() => agregar([{ nombre: f.nombre, cantidad: 1, unidad: f.unidad }], () => {})}><Plus size={13} aria-hidden />{f.nombre}</button>)}</div></div>}
        </section>
      )}
      {articulos.length === 0 && <section className="panel"><Vacio titulo="La lista está vacía">Agregue lo que va a comprar y cuánto. El precio se pone en la tienda, al marcar cada artículo.</Vacio></section>}
      {grupo(cerrada ? 'No se compró' : 'Por comprar', articulos.filter((a) => !a.en_canasto))}
      {grupo(cerrada ? 'Comprado' : 'En el canasto', articulos.filter((a) => a.en_canasto), canasto)}
      {pdf && <CompartirPdf titulo={l.nombre} cerrar={() => setPdf(false)} preparar={async () => (await import('../pdf.ts')).pdfLista(l, articulos, partida ? `${partida.nombre}, ${nombreMes(partida.mes)}` : lugarDe(l), disponible)} />}
      {comprar && <Comprar a={comprar} lugar={l.lugar} lugares={lugares} antes={deArticulo(conocidos, comprar)[0]} precios={deArticulo(precios, comprar).sort((x, y) => x.precio - y.precio).slice(0, 4)} cerrar={() => setComprar(null)} guardar={(x) => { cambiar(comprar, x); setComprar(null); }} />}
      {abrir === 'varios' && <Varios cerrar={() => setAbrir(null)} ocupado={accion.isPending} agregar={(r) => agregar(r, () => setAbrir(null))} />}
      {abrir === 'editar' && <EditorLista l={l} linea={partida?.nombre} cerrar={() => setAbrir(null)} />}
      {abrir === 'pagar' && <Pagar d={{ ...data, lista: { ...l, canasto, estimado, articulos: articulos.length, echados: articulos.filter((a) => a.en_canasto).length } }} cerrar={() => setAbrir(null)} />}
      {abrir === 'lugar' && <Ventana titulo="Dónde compró" cerrar={() => setAbrir(null)}><Formulario boton="Guardar" cerrar={() => setAbrir(null)} ocupado={accion.isPending} inicial={{ lugar: l.lugar }}
        campos={[{ n: 'lugar', e: 'Lugar de toda la compra', t: 'texto', opcional: true, max: 80, sugerencias: lugares, ayuda: 'Si algo lo compró en otro lado, toque ese artículo y cámbielo ahí.' }]}
        guardar={(v) => accion.mutate({ ruta: `/listas/${l.id}`, metodo: 'PATCH', cuerpo: { lugar: v.lugar }, listo: 'Lugar guardado' }, { onSuccess: () => setAbrir(null) })} /></Ventana>}
      {abrir === 'borrar' && <BorrarLista l={l} cerrar={() => setAbrir(null)} despues={() => navegar('/listas')} />}
      {quitar && <Borrar que="artículo" boton="Quitar" ruta={`/listas/${l.id}/articulos/${quitar.id}`} listo={`${quitar.nombre}: quitado`} cerrar={() => setQuitar(null)}>Se quitará “{quitar.nombre}” de la lista.</Borrar>}
      {articulo && <Ventana titulo={cerrada ? articulo.nombre : 'Editar artículo'} cerrar={() => setArticulo(null)}><Formulario boton="Guardar" cerrar={() => setArticulo(null)} inicial={{ ...articulo, lugar: articulo.lugar || l.lugar }}
        campos={[{ n: 'nombre', e: 'Artículo', t: 'texto', max: 80, si: () => !cerrada }, { n: 'cantidad', e: 'Cantidad', t: 'numero', media: true, paso: 0.001, ayuda: 'Acepta decimales, por ejemplo 1,5.', si: () => !cerrada }, { n: 'unidad', e: 'Medida', t: 'lista', opcional: true, media: true, op: UNIDADES.map((u): [string, string] => [u, u || 'Sin medida']), si: () => !cerrada }, { n: 'seccion', e: 'Pasillo', t: 'lista', op: SECCIONES.map((s): [string, string] => [s, s]), si: () => !cerrada }, { n: 'nota', e: 'Detalle', t: 'texto', opcional: true, max: 120, ayuda: 'La marca o el tamaño, por ejemplo.', si: () => !cerrada }, { n: 'precio', e: 'Precio c/u', t: 'monto', media: true, opcional: true, si: () => !cerrada && Boolean(articulo.en_canasto) }, { n: 'lugar', e: cerrada || articulo.en_canasto ? 'Dónde lo compró' : 'Dónde comprarlo', t: 'texto', opcional: true, max: 80, sugerencias: lugares }]}
        guardar={(v) => {
          const lugar = propio(v.lugar as string, l.lugar);
          if (cerrada) return accion.mutate({ ruta: `/listas/${l.id}/articulos/${articulo.id}`, metodo: 'PATCH', cuerpo: { lugar }, listo: 'Lugar guardado' }, { onSuccess: () => setArticulo(null) });
          // Si cambió el nombre y no el pasillo, se busca el que le toca.
          const seccion = v.nombre !== articulo.nombre && v.seccion === articulo.seccion ? seccionDe(v.nombre as string) : v.seccion as string;
          cambiar(articulo, { nombre: v.nombre as string, cantidad: Number(v.cantidad), precio: v.precio as number, lugar, seccion, unidad: (v.unidad as string | null) ?? '', nota: (v.nota as string | null) ?? '' }); setArticulo(null); }} /></Ventana>}
    </>
  );
}

export default function Listas() {
  const { id } = useParams();
  return id ? <Una key={id} id={id} /> : <Todas />;
}
