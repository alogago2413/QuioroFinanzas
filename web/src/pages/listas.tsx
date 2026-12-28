import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Check, ChevronLeft, Copy, Ellipsis, FileText, Minus, Plus, ShoppingBasket } from 'lucide-react';
import { fechaCorta, hoy, nombreMes, sumarDias } from '../../../shared/fechas.ts';
import { formatoDinero } from '../../../shared/dinero.ts';
import { consultas, usar, usarAccion } from '../api.ts';
import { camposDestino, cambioDestino, cuerpoDestino, destinoInicial, usarDestinos, type Destino } from '../destino.ts';
import { lugarDe, totalDe, type Articulo, type Lista } from '../lista.ts';
import type { Categoria, CompraWallet, Cuenta, Movimiento } from '../tipos.ts';
import { CompartirPdf } from '../ui/compartir-pdf.tsx';
import { Barra, CampoMonto, Carga, Confirmar, Dinero, efectivoDe, Encabezado, formasDePago, Formulario, Vacio, Ventana, type Valores } from '../ui/base.tsx';

interface Detalle { lista: Lista; articulos: Articulo[]; conocidos: { nombre: string; precio: number }[]; partida: { mes: string; nombre: string; planeado: number; real: number } | null }

/** Destino guardado de la lista. Si su mes ya se cerró, busca la misma línea en el siguiente presupuesto abierto. */
function destinoDeLista(d: Destino[], l: Lista, linea?: string): Valores {
  if (!l.mes) return { presupuesto: 'no', linea: null, categoria_id: l.categoria_id };
  if (d.some((x) => x.mes === l.mes)) return destinoInicial(d, { fecha: hoy(), mes: l.mes, partida_id: l.partida_id, categoria_id: l.categoria_id });
  const otro = destinoInicial(d, { fecha: hoy(), categoria_id: l.categoria_id });
  const igual = d.find((x) => x.mes === otro.presupuesto)?.partidas.find((p) => p.nombre === linea);
  return { ...otro, linea: igual?.id ?? (l.partida_id ? null : 'extra') };
}

function EditorLista({ l, linea, partida, cerrar }: { l?: Lista; linea?: string; partida?: number; cerrar: () => void }) {
  const destinos = usarDestinos();
  const categorias = usar<Categoria[]>('/categorias');
  const accion = usarAccion();
  const navegar = useNavigate();
  if (!destinos.data || !categorias.data) return <Ventana titulo="Lista de compras" cerrar={cerrar}><Carga error={destinos.error ?? categorias.error} /></Ventana>;
  const d = destinos.data;
  const pedida = d.flatMap((x) => x.partidas.map((p) => ({ mes: x.mes, p }))).find((x) => x.p.id === partida);
  const carrito = categorias.data.find((c) => c.icono === 'carrito')?.id;
  const donde = l ? destinoDeLista(d, l, linea) : destinoInicial(d, pedida ? { fecha: hoy(), mes: pedida.mes, partida_id: pedida.p.id } : { fecha: hoy(), categoria_id: carrito });
  return (
    <Ventana titulo={l ? 'Editar lista' : 'Nueva lista de compras'} cerrar={cerrar}>
      <Formulario boton={l ? 'Guardar cambios' : 'Crear lista'} cerrar={cerrar} ocupado={accion.isPending}
        inicial={{ nombre: l?.nombre ?? '', ...donde }} alCambiar={cambioDestino(d)}
        campos={[{ n: 'nombre', e: 'Nombre', t: 'texto', max: 80, ayuda: 'Por ejemplo: súper de la quincena.' }, ...camposDestino(d, categorias.data)]}
        guardar={(v) => accion.mutate({ ruta: l ? `/listas/${l.id}` : '/listas', metodo: l ? 'PUT' : 'POST', cuerpo: { nombre: v.nombre, ...cuerpoDestino(v) }, listo: l ? 'Lista actualizada' : undefined }, { onSuccess: (r) => { cerrar(); if (!l) navegar(`/listas/${r.id as number}`); } })} />
    </Ventana>
  );
}

function Todas() {
  const { data, error } = usar<Lista[]>('/listas');
  const [q, setQ] = useSearchParams();
  const [nueva, setNueva] = useState(q.has('nueva'));
  const accion = usarAccion();
  const navegar = useNavigate();
  if (!data) return <Carga error={error} />;
  const abiertas = data.filter((l) => !l.cerrada);
  const compradas = data.filter((l) => l.cerrada);
  return (
    <>
      <Encabezado titulo="Listas de compras" bajada="Ármela en casa, márquela en el súper con lo que le costó y, al pagar, cárguela al presupuesto que quiera o a ninguno."><button type="button" className="boton primario" onClick={() => setNueva(true)}><Plus size={17} aria-hidden />Nueva lista</button></Encabezado>
      {abiertas.length === 0 && <section className="panel"><Vacio titulo="No tiene listas pendientes" accion={<button type="button" className="boton primario" onClick={() => setNueva(true)}>Crear una lista</button>}>Puede tener varias a la vez, una por tienda o por ocasión.</Vacio></section>}
      <div className="rejilla">{abiertas.map((l) => (
        <Link key={l.id} to={`/listas/${l.id}`} className="panel lista-tarjeta">
          <div className="panel-alto"><h2><span className="ficha" data-color={3} aria-hidden><ShoppingBasket size={17} /></span>{l.nombre}</h2></div><small>{lugarDe(l)}</small>
          <span className="cifra"><Dinero v={l.echados ? l.canasto : l.estimado} /></span><small>{l.echados ? <>en el canasto, de <Dinero v={l.estimado} /> estimados</> : 'estimados'}</small>
          <Barra valor={l.echados} total={l.articulos} /><small>{l.articulos === 0 ? 'Todavía sin artículos' : `${l.echados} de ${l.articulos} artículos echados`}</small>
        </Link>))}</div>
      {compradas.length > 0 && <section className="panel"><h2>Compradas</h2><ul className="lista">{compradas.map((l) => (
        <li key={l.id}><span className="ficha" data-color={3} aria-hidden><Check size={16} /></span><Link className="crece sin-estilo" to={`/listas/${l.id}`}><b>{l.nombre}</b><small>{fechaCorta(l.cerrada)}, {lugarDe(l).toLowerCase()}</small></Link><Dinero v={l.total} />
          <button type="button" className="boton chico" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: `/listas/${l.id}/copiar`, listo: 'Lista copiada' }, { onSuccess: (r) => navegar(`/listas/${r.id as number}`) })}><Copy size={14} aria-hidden />Usar de nuevo</button></li>))}</ul></section>}
      {nueva && <EditorLista partida={Number(q.get('nueva')) || undefined} cerrar={() => { setNueva(false); if (q.has('nueva')) setQ({}, { replace: true }); }} />}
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
        inicial={{ compra: null, monto: l.canasto || l.estimado, comercio: '', cuenta_id: efectivoDe(cuentas.data), fecha: hoy(), ...destinoDeLista(lugares, l, partida?.nombre), completo: false, pasar_pendientes: faltan > 0 }} alCambiar={cambioDestino(lugares)}
        campos={[
          { n: 'compra', e: '¿Ya llegó desde Wallet?', t: 'lista', opcional: true, si: () => llegadas.length > 0, ayuda: 'Escójala si la compra ya aparece, para no contarla dos veces.', op: [['', 'No, anotar un gasto nuevo'], ...llegadas.map(({ k, x }): [string, string] => [k, `${formatoDinero(x.monto, x.moneda)} en ${x.comercio || 'sin descripción'}, ${fechaCorta(x.fecha)}`])] },
          { n: 'monto', e: 'Cuánto pagó en total', t: 'monto', grande: true, si: nuevo, ayuda: 'Corríjalo si la factura salió distinta.' },
          { n: 'comercio', e: 'Dónde compró', t: 'texto', opcional: true, si: nuevo },
          { n: 'cuenta_id', e: 'Pagado con', t: 'lista', opcional: true, media: true, op: formasDePago(cuentas.data), si: nuevo }, { n: 'fecha', e: 'Fecha', t: 'fecha', media: true, si: nuevo },
          ...camposDestino(lugares, categorias.data),
          { n: 'completo', e: 'Con esto queda completa esa línea', t: 'si', ayuda: 'Apáguelo si todavía va a comprar más con ese monto.', si: (v) => v.presupuesto !== 'no' && elegida(v)?.sobre === false },
          { n: 'pasar_pendientes', e: `Pasar ${faltan === 1 ? 'el artículo que faltó' : `los ${faltan} artículos que faltaron`} a otra lista`, t: 'si', si: () => faltan > 0 },
        ]}
        guardar={(v) => accion.mutate({ ruta: `/listas/${l.id}/pagar`, listo: 'Compra registrada', cuerpo: { ...(typeof v.compra === 'string' ? { [v.compra.startsWith('w') ? 'wallet_id' : 'movimiento_id']: Number(v.compra.slice(1)) } : {}), monto: v.monto, comercio: v.comercio, cuenta_id: v.cuenta_id, fecha: v.fecha, ...cuerpoDestino(v), completo: Boolean(v.completo), pasar_pendientes: Boolean(v.pasar_pendientes) } }, { onSuccess: () => navegar('/listas') })} />
    </Ventana>
  );
}

/** En la tienda: cuánto llevó y cuánto le costó. Se puede dar por pieza o por el total de la etiqueta. */
function Comprar({ a, cerrar, guardar }: { a: Articulo; cerrar: () => void; guardar: (x: Partial<Articulo>) => void }) {
  return (
    <Ventana titulo={`Lo compré: ${a.nombre}`} cerrar={cerrar}>
      <Formulario boton="Echar al canasto" cerrar={cerrar} inicial={{ cantidad: a.cantidad, forma: 'unidad', costo: a.precio }}
        alCambiar={(v, n) => (n !== 'forma' ? v : { ...v, costo: v.forma === 'total' ? Math.round((v.costo as number) * Number(v.cantidad)) : Math.round((v.costo as number) / (Number(v.cantidad) || 1)) })}
        campos={[{ n: 'cantidad', e: 'Cuánto compró', t: 'numero', paso: 0.001, ayuda: 'Unidades o peso, por ejemplo 2 o 1,5.' },
          { n: 'forma', e: 'El precio que va a poner es', t: 'segmento', op: [['unidad', 'De cada uno'], ['total', 'De todo']] }, { n: 'costo', e: 'Cuánto le costó', t: 'monto', grande: true, opcional: true }]}
        extra={(v) => (v.forma === 'unidad' && Number(v.cantidad) !== 1 && Number(v.costo) > 0 ? <p className="suave">En total: <b><Dinero v={Math.round(Number(v.cantidad) * Number(v.costo))} /></b></p> : null)}
        guardar={(v) => {
          const cantidad = Number(v.cantidad) || 1;
          const costo = Number(v.costo);
          guardar({ en_canasto: 1, cantidad, ...(v.forma === 'total' ? { costo, precio: Math.round(costo / cantidad) } : { costo: null, precio: costo }) });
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
  const [cantidad, setCantidad] = useState('1');
  const [precio, setPrecio] = useState(0);
  const [abrir, setAbrir] = useState<'editar' | 'pagar' | 'borrar' | null>(null);
  const [articulo, setArticulo] = useState<Articulo | null>(null);
  const [comprar, setComprar] = useState<Articulo | null>(null);
  const [pdf, setPdf] = useState(false);
  if (!data) return <Carga error={error} />;
  const { lista: l, articulos, conocidos, partida } = data;
  const cerrada = Boolean(l.cerrada);
  const canasto = articulos.reduce((t, a) => t + (a.en_canasto ? totalDe(a) : 0), 0);
  const estimado = articulos.reduce((t, a) => t + totalDe(a), 0);
  const disponible = partida ? partida.planeado - partida.real : null;
  const resto = disponible == null ? null : disponible - canasto;
  const sinPrecio = articulos.filter((a) => a.en_canasto && !a.precio).length;

  /** Se ve al instante y se guarda detrás: en el súper la conexión puede ser lenta. */
  const cambiar = (a: Articulo, parche: Partial<Articulo>) => {
    // El costo total anotado deja de valer si cambia la cantidad o el precio.
    if (!('costo' in parche) && ('cantidad' in parche || 'precio' in parche)) parche = { ...parche, costo: null };
    const nuevo = { ...a, ...parche };
    consultas.setQueryData<Detalle>(clave, (d) => d && { ...d, articulos: d.articulos.map((x) => (x.id === a.id ? { ...x, ...parche } : x)) });
    accion.mutate({ ruta: `/listas/${l.id}/articulos/${a.id}`, metodo: 'PUT', cuerpo: { nombre: nuevo.nombre, cantidad: nuevo.cantidad, precio: nuevo.precio, costo: nuevo.costo, en_canasto: Boolean(nuevo.en_canasto) } }, { onError: () => void consultas.invalidateQueries({ queryKey: clave }) });
  };
  const echar = (a: Articulo) => (a.en_canasto ? cambiar(a, { en_canasto: 0, costo: null }) : setComprar(a));
  const agregar = (e: FormEvent) => {
    e.preventDefault();
    accion.mutate({ ruta: `/listas/${l.id}/articulos`, cuerpo: { nombre, cantidad: Number(cantidad.replace(',', '.')) || 1, precio } }, { onSuccess: () => { setNombre(''); setCantidad('1'); setPrecio(0); entrada.current?.focus(); } });
  };
  const escribir = (t: string) => {
    setNombre(t);
    const antes = conocidos.find((x) => x.nombre.toLowerCase() === t.trim().toLowerCase());
    if (antes) setPrecio(antes.precio);
  };
  const grupo = (titulo: string, filas: Articulo[], total: number) => filas.length > 0 && (
    <section className="panel tablero"><div className="art-alto"><h2>{titulo} ({filas.length})</h2><span><Dinero v={total} /></span></div>
      {filas.map((a) => (
        <div key={a.id} className="art" data-echado={a.en_canasto || undefined}>
          <button type="button" className="echar" aria-pressed={Boolean(a.en_canasto)} disabled={cerrada} aria-label={a.en_canasto ? `Sacar ${a.nombre} del canasto` : `Ya compré ${a.nombre}`} onClick={() => echar(a)}><Check size={19} strokeWidth={3} /></button>
          <button type="button" className="sin-estilo" disabled={cerrada} onClick={() => setArticulo(a)}><b>{a.nombre}</b></button>
          {cerrada ? <small>{a.cantidad.toLocaleString('es-CR')} ×</small> : <span className="cantidad"><button type="button" className="icono" disabled={a.cantidad <= 1} aria-label={`Menos ${a.nombre}`} onClick={() => cambiar(a, { cantidad: Math.max(1, a.cantidad - 1) })}><Minus size={15} /></button><span>{a.cantidad.toLocaleString('es-CR')}</span><button type="button" className="icono" aria-label={`Más ${a.nombre}`} onClick={() => cambiar(a, { cantidad: a.cantidad + 1 })}><Plus size={15} /></button></span>}
          {cerrada ? <Dinero v={a.precio} /> : <Precio a={a} guardar={(p) => cambiar(a, { precio: p })} />}
          <Dinero v={totalDe(a)} />
        </div>))}
    </section>
  );
  return (
    <>
      <Link to="/listas" className="volver"><ChevronLeft size={16} aria-hidden />Listas de compras</Link>
      <Encabezado titulo={l.nombre} bajada={cerrada ? `Comprada el ${fechaCorta(l.cerrada)}` : partida ? `Se carga a ${partida.nombre}, ${nombreMes(partida.mes)}` : l.mes ? `Gasto extra de ${nombreMes(l.mes)}` : 'No está asignada a un presupuesto'}>
        {!cerrada && <button type="button" className="boton primario" disabled={articulos.length === 0} onClick={() => setAbrir('pagar')}>Terminar compra</button>}
        {articulos.length > 0 && <button type="button" className="boton" onClick={() => setPdf(true)}><FileText size={17} aria-hidden />PDF</button>}
        <details className="menu"><summary className="icono" aria-label="Más acciones"><Ellipsis size={19} /></summary><div>
          {!cerrada && <button type="button" onClick={() => setAbrir('editar')}>Cambiar nombre o presupuesto</button>}
          <button type="button" onClick={() => accion.mutate({ ruta: `/listas/${l.id}/copiar`, listo: 'Lista copiada' }, { onSuccess: (r) => navegar(`/listas/${r.id as number}`) })}>Hacer una copia</button>
          {cerrada && <button type="button" onClick={() => accion.mutate({ ruta: `/listas/${l.id}/abrir`, listo: 'Lista abierta de nuevo' })}>Abrir de nuevo{l.propio ? ' y quitar el gasto' : ''}</button>}
          <button type="button" className="texto-peligro" onClick={() => setAbrir('borrar')}>Borrar lista</button></div></details>
      </Encabezado>
      <section className="canasto" data-pasado={(resto != null && resto < 0 && !cerrada) || undefined} aria-label="Resumen de la compra">
        {cerrada ? <div><span><small>Pagado</small><b><Dinero v={l.total} /></b></span><span><small>Según la lista</small><b><Dinero v={canasto} /></b></span></div> : <>
          <div><span><small>En el canasto</small><b><Dinero v={canasto} /></b></span>
            {resto != null ? <span><small>{resto < 0 ? 'Se pasó del presupuesto por' : 'Le quedan del presupuesto'}</small><b><Dinero v={Math.abs(resto)} /></b></span> : <span><small>Toda la lista</small><b><Dinero v={estimado} /></b></span>}</div>
          <Barra valor={canasto} total={disponible != null && disponible > 0 ? disponible : estimado} />
          <small>{articulos.filter((a) => a.en_canasto).length} de {articulos.length} artículos{disponible != null && <>. Toda la lista suma <Dinero v={estimado} /></>}{sinPrecio > 0 && `. ${sinPrecio} sin precio`}</small></>}
      </section>
      {!cerrada && (
        <form className="panel agregar" onSubmit={agregar}>
          <div className="campo"><label htmlFor="art-nombre">Artículo</label><input ref={entrada} id="art-nombre" list="conocidos" required maxLength={80} autoComplete="off" placeholder="Arroz, 2 kg" value={nombre} onChange={(e) => escribir(e.target.value)} /></div>
          <div className="campo"><label htmlFor="art-cant">Cantidad</label><input id="art-cant" inputMode="decimal" pattern="\d+([.,]\d+)?" title="Un número, por ejemplo 2 o 1,5" value={cantidad} onChange={(e) => setCantidad(e.target.value)} /></div>
          <div className="campo"><label htmlFor="art-precio">Precio c/u</label><CampoMonto id="art-precio" valor={precio} cambiar={setPrecio} /></div>
          <button type="submit" className="boton primario" disabled={accion.isPending} aria-label="Agregar a la lista"><Plus size={17} aria-hidden />Agregar</button>
          <datalist id="conocidos">{conocidos.map((x) => <option key={x.nombre} value={x.nombre}>{formatoDinero(x.precio)}</option>)}</datalist>
        </form>
      )}
      {articulos.length === 0 && <section className="panel"><Vacio titulo="La lista está vacía">Agregue lo que va a comprar. El precio puede ponerlo ahora o en la tienda; la próxima vez Caudal se lo recuerda.</Vacio></section>}
      {grupo(cerrada ? 'No se compró' : 'Por comprar', articulos.filter((a) => !a.en_canasto), estimado - canasto)}
      {grupo(cerrada ? 'Comprado' : 'En el canasto', articulos.filter((a) => a.en_canasto), canasto)}
      {pdf && <CompartirPdf titulo={l.nombre} cerrar={() => setPdf(false)} preparar={async () => (await import('../pdf.ts')).pdfLista(l, articulos, partida ? `${partida.nombre}, ${nombreMes(partida.mes)}` : lugarDe(l))} />}
      {comprar && <Comprar a={comprar} cerrar={() => setComprar(null)} guardar={(x) => { cambiar(comprar, x); setComprar(null); }} />}
      {abrir === 'editar' && <EditorLista l={l} linea={partida?.nombre} cerrar={() => setAbrir(null)} />}
      {abrir === 'pagar' && <Pagar d={{ ...data, lista: { ...l, canasto, estimado, articulos: articulos.length, echados: articulos.filter((a) => a.en_canasto).length } }} cerrar={() => setAbrir(null)} />}
      {abrir === 'borrar' && <Confirmar titulo="Borrar lista" boton="Borrar" cerrar={() => setAbrir(null)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/listas/${l.id}`, metodo: 'DELETE', listo: 'Lista borrada' }, { onSuccess: () => navegar('/listas') })}><p>Se borrará “{l.nombre}” con sus artículos. {cerrada && 'El gasto registrado se conserva.'}</p></Confirmar>}
      {articulo && <Ventana titulo="Editar artículo" cerrar={() => setArticulo(null)}><Formulario boton="Guardar" cerrar={() => setArticulo(null)} inicial={{ ...articulo }}
        borrar={() => accion.mutate({ ruta: `/listas/${l.id}/articulos/${articulo.id}`, metodo: 'DELETE' }, { onSuccess: () => setArticulo(null) })}
        campos={[{ n: 'nombre', e: 'Artículo', t: 'texto', max: 80 }, { n: 'cantidad', e: 'Cantidad', t: 'numero', media: true, paso: 0.001, ayuda: 'Acepta decimales, por ejemplo 1,5 kg.' }, { n: 'precio', e: 'Precio c/u', t: 'monto', media: true, opcional: true }]}
        guardar={(v) => { cambiar(articulo, { nombre: v.nombre as string, cantidad: Number(v.cantidad), precio: v.precio as number }); setArticulo(null); }} /></Ventana>}
    </>
  );
}

export default function Listas() {
  const { id } = useParams();
  return id ? <Una key={id} id={id} /> : <Todas />;
}
