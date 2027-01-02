import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Check, ChevronRight, Pencil, Plus, Repeat, ShoppingBasket, Trash2, Undo2 } from 'lucide-react';
import { formatoDinero, type Moneda } from '../../../shared/dinero.ts';
import { diaDe, diasDelMes, fechaCorta, fechaLarga, hoy } from '../../../shared/fechas.ts';
import { estadoPartida, pendienteDe, type MovimientoPlan, type Partida, type ResumenMes } from '../../../shared/presupuesto.ts';
import { usar, usarAccion } from '../api.ts';
import type { Categoria, Movimiento } from '../tipos.ts';
import { Acciones, Barra, CampoMonto, Carga, Confirmar, Dinero, IconoCategoria, Ventana } from '../ui/base.tsx';
import { FormularioMovimiento } from './movimiento-editor.tsx';
import { conPago, EditarAqui, EditarLinea, pagoUnico } from './plan-editar.tsx';

export const VERBO = { ingreso: 'Recibir', gasto: 'Pagar', deuda: 'Pagar', ahorro: 'Ahorrar' } as const;
export const HECHO = { ingreso: 'Recibido', gasto: 'Pagado', deuda: 'Pagado', ahorro: 'Ahorrado' } as const;
const suma = <T,>(l: T[], f: (x: T) => number) => l.reduce((t, x) => t + f(x), 0);

function Estado({ p, mes }: { p: Partida; mes: string }) {
  const e = estadoPartida(p, mes, hoy());
  const texto = { hecho: p.sobre ? 'Todo gastado' : HECHO[p.tipo], parcial: p.sobre ? 'En uso' : 'En parte', atrasado: `Atrasado, día ${p.dia}`, excedido: 'De más', pendiente: p.sobre ? 'Sin compras' : `Día ${p.dia}` }[e];
  return <span className="estado" data-estado={p.sobre && e === 'parcial' ? 'pendiente' : e}>{e === 'hecho' && <Check size={13} aria-hidden />}{texto}</span>;
}

/** El monto del presupuesto se cambia ahí mismo, sin abrir una ventana. */
function MontoEditable({ p, fijo }: { p: Partida; fijo: boolean }) {
  const accion = usarAccion();
  const [editando, setEditando] = useState(false);
  const [monto, setMonto] = useState(p.planeado);
  if (!editando) return <button type="button" className="editable" disabled={fijo} title={fijo ? undefined : 'Cambiar el monto'} aria-label={`Presupuesto de ${p.nombre}: ${formatoDinero(p.planeado)}`} onClick={() => { setMonto(p.planeado); setEditando(true); }}><Dinero v={p.planeado} /></button>;
  const { nombre, categoria_id, sobre, quincena, dia } = p;
  const guardar = () => { setEditando(false); if (monto !== p.planeado) accion.mutate({ ruta: `/partidas/${p.id}`, metodo: 'PUT', cuerpo: { nombre, categoria_id, sobre, planeado: monto, quincena, dia }, listo: `${p.nombre}: ${formatoDinero(monto)} este mes` }); };
  return <form ref={(f) => { const i = f?.querySelector('input'); if (i && document.activeElement !== i) i.focus(); }} onSubmit={(e) => { e.preventDefault(); guardar(); }} onBlur={guardar} onKeyDown={(e) => { if (e.key === 'Escape') { setMonto(p.planeado); setEditando(false); } }}><CampoMonto valor={monto} cambiar={setMonto} /></form>;
}

const Monto = ({ m }: { m: MovimientoPlan }) => (m.monto ? <Dinero v={m.monto} /> : <small>Falta tipo de cambio</small>);
export type Edicion = { que: 'linea' | 'mov'; id: number } | null;
export interface Contexto { mes: string; cerrado: boolean; cuenta: (id: number | null) => string | undefined; /** Lo que se está editando, ahí mismo en su lugar. */ enEdicion: Edicion; ponerEdicion: (e: Edicion) => void; dividida: (p: Partida) => boolean; borrarMov: (m: MovimientoPlan) => void; quitar: (p: Partida) => void; registrar: (p: Partida) => void; deshacer: (p: Partida) => void }

/** Una línea del presupuesto. Al tocarla se abre ahí mismo lo que lleva registrado. */
export function Fila({ p, ver: parte, movs, x, icono, abierta }: { p: Partida; ver?: Partida; movs: MovimientoPlan[]; x: Contexto; icono?: ReactNode; abierta: boolean }) {
  const accion = usarAccion();
  const v = parte ?? p; // con el filtro por quincena o semana, lo que toca de un gasto variable
  const [ver, setVer] = useState(abierta);
  const caja = useRef<HTMLDivElement>(null);
  // Quien llega desde un aviso o un correo cae directo en su línea.
  useEffect(() => { if (abierta) requestAnimationFrame(() => caja.current?.scrollIntoView({ block: 'center' })); }, [abierta]);
  const falta = pendienteDe(v);
  const hecho = !p.sobre && p.registros > 0 && falta === 0;
  const pasado = p.tipo !== 'ingreso' && v.real > v.planeado;
  const uno = movs.length === 1 ? movs[0]! : null;
  const unico = pagoUnico(p, movs);
  const editable = p.tipo === 'ingreso' || p.tipo === 'gasto' || (p.tipo === 'deuda' && conPago(p, movs));
  const cerrar = () => x.ponerEdicion(null);
  if (x.enEdicion?.que === 'linea' && x.enEdicion.id === p.id) return <div className="lin-caja"><EditarLinea p={p} mes={x.mes} movs={movs} dividida={x.dividida(p)} cerrar={cerrar} /></div>;
  const resumen = uno && !p.sobre ? [fechaCorta(uno.fecha), x.cuenta(uno.cuenta_id)].filter(Boolean).join(', ') : movs.length ? `${movs.length} ${p.sobre ? (movs.length === 1 ? 'compra' : 'compras') : 'registros'}` : '';
  const compras = p.sobre && v.planeado > 0 && <small>{pasado ? <span className="negativo">Se pasó por <Dinero v={v.real - v.planeado} /></span> : <>Le quedan <b><Dinero v={falta} /></b></>}</small>;
  const dias = diasDelMes(x.mes) - diaDe(hoy()) + 1;
  return (
    <div className="lin-caja" ref={caja} data-abierta={ver || undefined}>
      <div className="lin" data-hecho={hecho || undefined}>
        <button type="button" className="lin-que sin-estilo" aria-expanded={ver} onClick={() => setVer(!ver)}><ChevronRight size={16} className="flecha" aria-hidden />{icono}<span><b>{p.nombre}</b>{resumen && <small>{resumen}</small>}{compras}</span></button>
        <span className="lin-estado"><Estado p={v} mes={x.mes} /></span>
        <span className="lin-plan num"><span className="rot-movil">de </span><MontoEditable p={v} fijo={Boolean(parte) || x.cerrado || p.tipo === 'ahorro' || p.tipo === 'deuda'} /></span>
        <span className="lin-real num"><Dinero v={v.real} tono={pasado ? 'negativo' : undefined} /></span>
        <span className="lin-dif num suave">{falta > 0 ? <Dinero v={falta} /> : pasado ? <span className="negativo">+<Dinero v={v.real - v.planeado} /></span> : ''}</span>
        <span className="lin-accion">{!x.cerrado && !hecho && <button type="button" className="boton chico" onClick={() => x.registrar(p)}>{p.sobre ? <><Plus size={14} aria-hidden />Anotar</> : VERBO[p.tipo]}</button>}{!x.cerrado && <Acciones iconos nombre={p.nombre} verbo="Quitar" editar={editable ? () => x.ponerEdicion({ que: 'linea', id: p.id }) : undefined} borrar={() => x.quitar(p)} />}</span>
      </div>
      {p.sobre && v.planeado > 0 && <div className="lin-barra"><Barra valor={v.real} total={v.planeado} tono={pasado ? 'negativo' : 'primario'} /></div>}
      {ver && <div className="lin-det">
        {unico ? <p className="suave">{HECHO[p.tipo]} el {fechaLarga(unico.fecha)}{x.cuenta(unico.cuenta_id) && `, ${p.tipo === 'ingreso' ? 'en' : 'con'} ${x.cuenta(unico.cuenta_id)}`}{unico.nombre && unico.nombre !== p.nombre && `: ${unico.nombre}`}.</p>
          : movs.length > 0 ? <ul>{movs.map((m) => m.tipo !== 'ahorro' && x.enEdicion?.que === 'mov' && x.enEdicion.id === m.id ? <li key={`${m.tipo}${m.id}`} className="en-edicion"><EditarAqui id={m.id} cerrar={cerrar} /></li> : <li key={`${m.tipo}${m.id}`}><span className="det-fecha">{fechaCorta(m.fecha)}</span><span className="crece">{m.nombre || p.nombre}{x.cuenta(m.cuenta_id) && <small>{x.cuenta(m.cuenta_id)}</small>}</span><Monto m={m} />
          {m.tipo !== 'ahorro' && !x.cerrado && <button type="button" className="icono" onClick={() => x.ponerEdicion({ que: 'mov', id: m.id })} aria-label={`Editar ${m.nombre || p.nombre}`} title="Editar"><Pencil size={14} /></button>}
          {!x.cerrado && <button type="button" className="icono texto-peligro" onClick={() => x.borrarMov(m)} aria-label={`Borrar ${m.nombre || p.nombre}`} title="Borrar"><Trash2 size={14} /></button>}</li>)}</ul>
          : <p className="suave">{p.sobre ? `Todavía no hay compras. Toque Anotar cada vez que gaste en ${p.nombre}.` : `Todavía no hay nada registrado. Está previsto para el día ${p.dia}.`}</p>}
        {p.sobre && !parte && !x.cerrado && falta > 0 && hoy().startsWith(x.mes) && <p className="suave">Le queda <b><Dinero v={falta} /></b>: alcanza para <Dinero v={Math.floor(falta / dias / 100) * 100} /> por día.</p>}
        {!x.cerrado && !p.sobre && p.registros > 0 && p.real < p.planeado && <p className="suave">{p.hecho ? <>Fueron <Dinero v={p.planeado - p.real} /> menos de lo presupuestado. Se toma en cuenta lo real.</> : <>Faltan <Dinero v={falta} /> para lo presupuestado. Si ya no {p.tipo === 'ingreso' ? 'los espera' : 'los va a pagar'}, márquelo completo y se toma en cuenta solo lo real.</>}</p>}
        <div className="acciones">
          {!x.cerrado && !p.sobre && p.registros > 0 && p.real < p.planeado && <button type="button" className="boton chico" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: `/partidas/${p.id}/completo`, metodo: 'PUT', cuerpo: { completo: !p.hecho }, listo: p.hecho ? 'Queda pendiente el resto' : 'Se toma en cuenta lo real' })}><Check size={14} aria-hidden />{p.hecho ? 'Todavía falta el resto' : 'Ya está completo'}</button>}
          {!x.cerrado && !p.sobre && p.registros > 0 && <button type="button" className="boton chico" onClick={() => x.deshacer(p)}><Undo2 size={14} aria-hidden />Deshacer</button>}
          {!x.cerrado && p.tipo === 'gasto' && !p.sobre && !p.extra && <button type="button" className="boton chico" disabled={accion.isPending} title="Para anotar cada compra, como la gasolina" onClick={() => accion.mutate({ ruta: `/partidas/${p.id}/dia-a-dia`, metodo: 'PUT', listo: `${p.nombre} pasó a gastos del día a día` })}><Repeat size={14} aria-hidden />Lo gasto poco a poco</button>}
          {!x.cerrado && p.sobre && <Link className="boton chico" to={`/listas?nueva=${p.id}`}><ShoppingBasket size={14} aria-hidden />Hacer lista de compras</Link>}
          {p.ref_id && p.tipo === 'deuda' && <Link className="boton chico" to={`/deudas/${p.ref_id}`}>Ver la deuda</Link>}
          {p.ref_id && p.tipo === 'ahorro' && <Link className="boton chico" to={`/ahorros/${p.ref_id}`}>Ver el ahorro</Link>}
        </div>
      </div>}
    </div>
  );
}

/** Lo que se movió este mes sin estar en el presupuesto. */
export function FilaExtra({ m, x }: { m: MovimientoPlan; x: Contexto }) {
  if (m.tipo !== 'ahorro' && x.enEdicion?.que === 'mov' && x.enEdicion.id === m.id) return <EditarAqui id={m.id} cerrar={() => x.ponerEdicion(null)} />;
  return (
    <div className="lin" data-extra>
      <span className="lin-que"><span><b>{m.nombre || (m.tipo === 'ahorro' ? (m.monto < 0 ? 'Retiro de un ahorro' : 'Abono a un ahorro') : 'Sin descripción')}</b><small>{[fechaCorta(m.fecha), x.cuenta(m.cuenta_id)].filter(Boolean).join(', ')}</small></span></span>
      <span className="lin-estado"><span className="estado" data-estado="extra">Extra</span></span>
      <span className="lin-plan num" />
      <span className="lin-real num"><Monto m={m} /></span>
      <span className="lin-dif num" />
      <span className="lin-accion">{!x.cerrado && m.tipo !== 'ahorro' && <button type="button" className="icono" onClick={() => x.ponerEdicion({ que: 'mov', id: m.id })} aria-label={`Editar ${m.nombre || 'gasto extra'}`} title="Editar o pasar a una línea del presupuesto"><Pencil size={15} /></button>}{!x.cerrado && <button type="button" className="icono texto-peligro" onClick={() => x.borrarMov(m)} aria-label={`Borrar ${m.nombre || 'gasto extra'}`} title="Borrar"><Trash2 size={15} /></button>}</span>
    </div>
  );
}

/** De dónde sale el resultado: primero lo que ya pasó de verdad y después lo que falta según el presupuesto. */
export function CuentaReal({ r, cerrado }: { r: ResumenMes; cerrado: boolean }) {
  const linea = (signo: string, t: string, v: number) => <div><dt><span aria-hidden>{signo}</span>{t}</dt><dd><Dinero v={v} /></dd></div>;
  const total = (t: string, v: number) => <div className="total"><dt>{t}</dt><dd><Dinero v={v} tono={v < 0 ? 'negativo' : undefined} /></dd></div>;
  const apartar = suma(r.pendientes.filter((p) => p.tipo === 'ahorro'), (p) => p.monto);
  const cambio = r.al_cierre - (r.inicial + r.plan.resultado);
  return (
    <section className="panel cuenta-real"><h2>Cómo va de verdad</h2>
      <div className="dos iguales">
        <dl><h3>Lo que ya pasó</h3>{linea('', 'Empezó con', r.inicial)}{linea('+', 'Ha recibido', r.real.ingresos)}{linea('−', 'Ha pagado', r.real.gastos)}{r.real.ahorros !== 0 && linea('−', 'Ha ahorrado', r.real.ahorros)}{total(cerrado ? 'Cerró con' : 'Tiene hoy', r.en_mano)}</dl>
        {!cerrado && <dl><h3>Lo que falta, según el presupuesto</h3>{linea('', 'Tiene hoy', r.en_mano)}{linea('+', 'Por recibir', r.por_recibir)}{linea('−', 'Por pagar', r.por_pagar - apartar)}{apartar > 0 && linea('−', 'Por ahorrar', apartar)}{total(r.al_cierre < 0 ? 'Le faltarán al cierre' : 'Le quedarán al cierre', r.al_cierre)}</dl>}
      </div>
      {cambio !== 0 && <p className="suave">Son <b><Dinero v={Math.abs(cambio)} /></b> {cambio > 0 ? 'más' : 'menos'} de lo que había presupuestado, por lo que de verdad ha recibido y pagado.</p>}
    </section>
  );
}

/** Un bloque del presupuesto con sus totales a la vista. */
export function Bloque({ titulo, nota, tono, plan, real, falta, children }: { titulo: string; nota?: string; tono: string; plan: number | null; real: number; falta?: number; children: ReactNode }) {
  const pasado = plan != null && tono !== 'entra' && real > plan;
  return (
    <section className="panel tablero bloque" data-tono={tono} aria-label={titulo}>
      <div className="bloque-alto"><div><h2>{titulo}</h2>{nota && <small>{nota}</small>}</div>
        <dl>{plan != null && <div className="c-plan"><dt>Presupuesto</dt><dd><Dinero v={plan} /></dd></div>}<div className="c-real"><dt>Real</dt><dd className={pasado ? 'negativo' : ''}><Dinero v={real} /></dd></div>{plan != null && <div className="c-falta"><dt>Falta</dt><dd><Dinero v={falta ?? 0} /></dd></div>}</dl></div>
      {plan != null && <Barra valor={real} total={plan} tono={pasado ? 'negativo' : 'primario'} />}
      {children}
    </section>
  );
}

/** Separa por categoría, de la que más pesa a la que menos. */
export function porCategoria<T extends { categoria_id: number | null }>(lista: T[], peso: (x: T) => number): [number | null, T[]][] {
  return [...Map.groupBy(lista, (x) => x.categoria_id)].sort((a, b) => suma(b[1], peso) - suma(a[1], peso));
}
export function Tipo({ c, total, extra, children }: { c?: Categoria | null; total: number; extra?: boolean; children: ReactNode }) {
  return <div className="tipo"><div className="tipo-alto"><h3><IconoCategoria c={c} />{c?.nombre ?? 'Sin categoría'}</h3><span className={extra ? 'c-real dinero' : 'c-plan dinero'}><Dinero v={total} /></span></div>{children}</div>;
}

/** Quitar una línea solo de este mes. */
export function QuitarLinea({ p, cerrar }: { p: Partida; cerrar: () => void }) {
  const accion = usarAccion();
  const fijo = p.ref_id && { ingreso: 'sus ingresos fijos', gasto: 'sus gastos fijos', deuda: 'sus deudas', ahorro: 'sus ahorros' }[p.tipo];
  return <Confirmar titulo="Quitar del presupuesto" boton="Quitar" cerrar={cerrar} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/partidas/${p.id}`, metodo: 'DELETE', listo: 'Línea quitada' }, { onSuccess: cerrar })}><p>“{p.nombre}” saldrá del presupuesto de este mes.{p.registros > 0 && ' Lo que ya registró no se borra: queda marcado como extra.'}{fijo && ` Los meses nuevos la seguirán trayendo mientras esté en ${fijo}.`}</p></Confirmar>;
}

/** Borrar algo registrado: el dinero deja de contar en el presupuesto, en la cuenta y en la deuda o el ahorro. */
export function BorrarMovimiento({ m, linea, cerrar }: { m: { id: number; tipo: string; fecha: string; nombre: string; monto: number; moneda?: Moneda; partida_id: number | null }; linea?: Partida; cerrar: () => void }) {
  const accion = usarAccion();
  const nombre = m.nombre || linea?.nombre || 'Sin descripción';
  return <Confirmar titulo="Borrar movimiento" boton="Borrar" cerrar={cerrar} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: m.tipo === 'ahorro' ? `/ahorros/movimientos/${m.id}` : `/movimientos/${m.id}`, metodo: 'DELETE', listo: 'Movimiento borrado' }, { onSuccess: cerrar })}><p>Se borrará “{nombre}” del {fechaLarga(m.fecha)}, por <b><Dinero v={Math.abs(m.monto)} m={m.moneda} /></b>.{!linea && m.partida_id && ' Está en un presupuesto: su línea volverá a quedar pendiente.'}{linea?.tipo === 'deuda' && ' La deuda vuelve a subir lo que ese pago había bajado.'}{linea && !linea.sobre && ` “${linea.nombre}” volverá a quedar pendiente por ese monto.`} No se puede deshacer.</p></Confirmar>;
}

/** Editar un movimiento desde la lista de movimientos. */
export function EditarMovimiento({ id, cerrar }: { id: number; cerrar: () => void }) {
  const { data, error } = usar<{ movimiento: Movimiento }>(`/movimientos/${id}`);
  return <Ventana titulo="Editar movimiento" cerrar={cerrar}>{data ? <FormularioMovimiento mov={data.movimiento} cerrar={cerrar} /> : <Carga error={error} />}</Ventana>;
}
