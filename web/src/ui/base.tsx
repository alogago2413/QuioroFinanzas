import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react';
import {
  Banknote, BookOpen, Car, ChevronDown, ChevronLeft, ChevronRight, CreditCard, Dumbbell, Gift, HeartPulse, House, Landmark, PawPrint, Plane, ReceiptText, Repeat, Shirt, ShoppingBag, ShoppingCart,
  Check, Circle, TriangleAlert, Pencil, Smartphone, Tag, Ticket, Trash2, Utensils, X, type LucideIcon, Eye, EyeOff } from 'lucide-react';
import { fuerzaDe, REQUISITOS } from '../../../shared/clave.ts';
import { formatoDinero, leerMonto, MONEDAS, simbolo, type Moneda } from '../../../shared/dinero.ts';
import { CampoFecha } from './fecha.tsx';
import { nombreMes, sumarMeses } from '../../../shared/fechas.ts';
import type { Categoria, Cuenta, Tasa, TipoCuenta } from '../tipos.ts';
import { quitarAviso, usarAvisos } from './avisos.ts';

export const ICONOS: Record<string, LucideIcon> = {
  etiqueta: Tag, casa: House, recibo: ReceiptText, carrito: ShoppingCart, carro: Car, cubiertos: Utensils, salud: HeartPulse, libro: BookOpen, boleto: Ticket, bolsa: ShoppingBag,
  repetir: Repeat, tarjeta: CreditCard, avion: Plane, regalo: Gift, mascota: PawPrint, ropa: Shirt, deporte: Dumbbell,
};
export const ICONO_CUENTA: Record<TipoCuenta, LucideIcon> = { credito: CreditCard, debito: CreditCard, cuenta: Landmark, efectivo: Banknote, sinpe: Smartphone };
export const TIPO_CUENTA: Record<TipoCuenta, string> = { credito: 'Tarjeta de crédito', debito: 'Tarjeta de débito', cuenta: 'Cuenta bancaria', efectivo: 'Efectivo', sinpe: 'SINPE Móvil' };

export const esTarjeta = (tipo: string): boolean => tipo === 'credito' || tipo === 'debito';
export const detalleCuenta = (c: Cuenta): string => [c.institucion || TIPO_CUENTA[c.tipo], c.ultimos4 && `•• ${c.ultimos4}`].filter(Boolean).join(' ');
/** Lo que vale hoy en colones algo que tiene en otra moneda. */
export const enColones = (monto: number, m: Moneda, tasas: Tasa[] | undefined): number => Math.round(monto * (m === 'CRC' ? 1 : tasas?.find((t) => t.moneda === m)?.compra ?? 0));

export function Dinero({ v, m = 'CRC', signo, tono }: { v: number; m?: Moneda; signo?: boolean; tono?: 'auto' | 'positivo' | 'negativo' }) {
  const clase = tono === 'auto' ? (v < 0 ? 'negativo' : v > 0 ? 'positivo' : '') : tono ?? '';
  // El símbolo va aparte para separarlo del primer número: en letra grande se encimaban.
  const s = simbolo(m);
  const [antes, despues] = formatoDinero(v, m, { signo }).split(s);
  return <span className={`dinero ${clase}`}>{antes}<span className="simbolo">{s}</span>{despues}</span>;
}
export function IconoCategoria({ c }: { c?: Categoria | null }) {
  const I = ICONOS[c?.icono ?? 'etiqueta'] ?? Tag;
  return <span className="ficha" data-color={c?.color ?? 0} aria-hidden><I size={17} /></span>;
}
export function Barra({ valor, total, tono, color }: { valor: number; total: number; tono?: 'positivo' | 'negativo' | 'primario'; color?: number }) {
  const p = total > 0 ? Math.max(0, Math.min(100, valor / total * 100)) : valor > 0 ? 100 : 0;
  return <span className="barra" aria-hidden><span style={{ width: `${p}%` }} data-tono={tono ?? 'primario'} data-color={color} /></span>;
}
export function Vacio({ titulo, children, accion }: { titulo: string; children?: ReactNode; accion?: ReactNode }) {
  return <div className="vacio"><svg viewBox="4 10 58 50" width="64" aria-hidden><path d="M38 21C49 20 57 27 57 38C52 34 47 33 41 33M40 37C46 37 50 38 53 40C48 42 42 43 36 43M26 15A15 15 0 0 1 33 43C33 49 29 53 22 55H9V32A17 17 0 0 1 26 15ZM25 27v1" /></svg><h3>{titulo}</h3>{children && <p>{children}</p>}{accion}</div>;
}
export function Encabezado({ titulo, bajada, antes, children }: { titulo: string; bajada?: ReactNode; antes?: ReactNode; children?: ReactNode }) {
  useEffect(() => { document.title = `${titulo} · Quioro Finanzas`; }, [titulo]);
  return <header className="encabezado"><div className="titulo-cuenta">{antes}<div><h1>{titulo}</h1>{bajada && <p>{bajada}</p>}</div></div>{children && <div className="acciones">{children}</div>}</header>;
}
export function MesNav({ mes, ir, hasta }: { mes: string; ir: (mes: string) => void; hasta?: string }) {
  return <div className="mes-nav no-imprimir" role="group" aria-label="Mes"><button type="button" className="icono" onClick={() => ir(sumarMeses(mes, -1))} aria-label="Mes anterior"><ChevronLeft size={18} /></button><b aria-live="polite">{nombreMes(mes)}</b><button type="button" className="icono" disabled={hasta != null && mes >= hasta} onClick={() => ir(sumarMeses(mes, 1))} aria-label="Mes siguiente"><ChevronRight size={18} /></button></div>;
}
export function Carga({ error }: { error?: Error | null }) {
  if (error) return <div className="vacio" role="alert"><h3>No se pudo cargar</h3><p>{error.message}</p></div>;
  return <div className="carga" role="status"><span /><span /><span /><b className="oculto">Cargando</b></div>;
}
export function Avisos() {
  return <div className="avisos">{usarAvisos().map((a) => <div key={a.id} className="aviso" data-tono={a.tono} role={a.tono === 'error' ? 'alert' : 'status'}>
    {a.tono === 'error' ? <TriangleAlert size={22} aria-hidden /> : <Check size={18} aria-hidden />}<span>{a.tono === 'error' && <b>No se pudo completar</b>}{a.texto}</span>
    <button type="button" className="icono" onClick={() => quitarAviso(a.id)} aria-label="Cerrar el aviso"><X size={18} /></button></div>)}</div>;
}
export function Pestanas<T extends string>({ valor, opciones, cambiar, etiqueta }: { valor: T; opciones: [T, string][]; cambiar: (v: T) => void; etiqueta: string }) {
  return <div className="pestanas" role="group" aria-label={etiqueta}>{opciones.map(([v, t]) => <button key={v} type="button" aria-pressed={v === valor} onClick={() => cambiar(v)}>{t}</button>)}</div>;
}

/** Ventana: centrada en escritorio, hoja inferior en el teléfono. */
export function Ventana({ titulo, cerrar, children, ancha }: { titulo: string; cerrar: () => void; children: ReactNode; ancha?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className="ventana" data-ancha={ancha || undefined} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); cerrar(); }} onMouseDown={(e) => { if (e.target === ref.current) cerrar(); }}>
      <div className="ventana-caja">
        <header><h2 id={id}>{titulo}</h2><button type="button" className="icono" onClick={cerrar} aria-label="Cerrar"><X size={20} /></button></header>
        {children}
      </div>
      {/* La ventana se dibuja encima de toda la página: sin esto, taparía los avisos. */}
      <Avisos />
    </dialog>
  );
}
export function Confirmar({ titulo, children, boton, cerrar, aceptar, ocupado }: { titulo: string; children: ReactNode; boton: string; cerrar: () => void; aceptar: () => void; ocupado?: boolean }) {
  return <Ventana titulo={titulo} cerrar={cerrar}><div className="cuerpo">{children}</div><footer><button type="button" className="boton" onClick={cerrar}>Cancelar</button><button type="button" className="boton peligro" disabled={ocupado} onClick={aceptar}>{boton}</button></footer></Ventana>;
}

const aTexto = (c: number | null) => (c == null || c === 0 ? '' : formatoDinero(c).replace(/[₡]/, '').replace('−', '-'));
export function CampoMonto({ valor, cambiar, id, moneda = 'CRC', grande, requerido, enfocar }: { valor: number; cambiar: (v: number) => void; id?: string; moneda?: Moneda; grande?: boolean; requerido?: boolean; enfocar?: boolean }) {
  const [texto, setTexto] = useState(aTexto(valor));
  const enfocado = useRef(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!enfocado.current) setTexto(aTexto(valor)); }, [valor]);
  // Espera a que la ventana abra: al abrirse, el navegador enfoca su primer botón.
  useEffect(() => { if (!enfocar) return; const t = setTimeout(() => ref.current?.focus(), 30); return () => clearTimeout(t); }, [enfocar]);
  const escribir = (t: string) => {
    setTexto(t);
    const leido = t.trim() ? leerMonto(t) : { centimos: 0 };
    ref.current?.setCustomValidity(leido ? '' : 'Escriba solo el monto, por ejemplo 12500 o 12 500,50.');
    if (leido) cambiar(leido.centimos);
  };
  return (
    <span className="monto" data-grande={grande || undefined}>
      <span aria-hidden>{simbolo(moneda)}</span>
      <input ref={ref} id={id} inputMode="decimal" autoComplete="off" placeholder="0" required={requerido} value={texto} onChange={(e) => escribir(e.target.value)}
        onFocus={(e) => { enfocado.current = true; e.target.select(); }} onBlur={() => { enfocado.current = false; setTexto(aTexto(valor)); }} />
    </span>
  );
}

/** Qué se puede hacer con cada cosa de una lista, siempre a la vista y con su nombre. `iconos` es para tablas apretadas. */
/** Marca, en una fila de fichas, cuál es la que está abierta abajo. */
export const Viendo = () => <span className="viendo"><Check size={13} aria-hidden />Viendo</span>;
/** La cuenta o tarjeta escogida, con todo lo que se le puede hacer. */
export function Escogida({ c, detalle, children }: { c: Cuenta; detalle: string; children: ReactNode }) {
  const I = ICONO_CUENTA[c.tipo];
  return <section className="panel escogida" data-color={c.color} aria-label={c.nombre}><span className="ficha" data-color={c.color} aria-hidden><I size={20} /></span><div className="crece"><h2 className="grande">{c.nombre}</h2><small>{detalle}</small></div><div className="acciones">{children}</div></section>;
}
export function Acciones({ nombre, editar, borrar, verbo = 'Borrar', iconos, children }: { nombre: string; editar?: () => void; borrar?: () => void; verbo?: string; iconos?: boolean; children?: ReactNode }) {
  const clase = iconos ? 'icono' : 'boton chico';
  return (
    <span className="fila-acciones no-imprimir" data-iconos={iconos || undefined}>{children}
      {editar && <button type="button" className={clase} onClick={editar} aria-label={`Editar ${nombre}`} title={iconos ? 'Editar' : undefined}><Pencil size={iconos ? 16 : 14} aria-hidden />{!iconos && 'Editar'}</button>}
      {borrar && <button type="button" className={`${clase} texto-peligro`} onClick={borrar} aria-label={`${verbo} ${nombre}`} title={iconos ? verbo : undefined}><Trash2 size={iconos ? 16 : 14} aria-hidden />{!iconos && verbo}</button>}
    </span>
  );
}

/* Formulario a partir de una descripción de campos: todas las ventanas de la aplicación se ven y validan igual. */
export type Valores = Record<string, unknown>;
/** El tercer dato, si viene, es el grupo en que se muestra la opción. */
export type Opciones = [string | number, string, string?][];
export const ListaOpciones = ({ op }: { op: Opciones }) => <>{[...Map.groupBy(op, ([, , g]) => g ?? '')].map(([g, l]) => { const o = l.map(([k, t]) => <option key={k} value={k}>{t}</option>); return g ? <optgroup key={g} label={g}>{o}</optgroup> : o; })}</>;
export interface Campo {
  n: string; e: string;
  t: 'texto' | 'monto' | 'numero' | 'fecha' | 'mes' | 'dia' | 'lista' | 'segmento' | 'si' | 'nota' | 'color' | 'icono' | 'correo' | 'clave' | 'hora' | 'propio';
  op?: Opciones | ((v: Valores) => Opciones); ayuda?: ReactNode | ((v: Valores) => ReactNode); opcional?: boolean; si?: (v: Valores) => boolean; media?: boolean; grande?: boolean; min?: number; max?: number; paso?: number; auto?: string;
  /** Debe repetir lo escrito en este otro campo. */ igualA?: string;
  /** Para `t: 'texto'`: lo que ya usó antes. */ sugerencias?: string[];
  /** Para `t: 'monto'` en una moneda distinta a la del formulario. */ moneda?: (v: Valores) => Moneda;
  /** Va dentro de «Más detalles». */ mas?: boolean;
  /** Control a la medida, para `t: 'propio'`. */ ver?: (v: Valores, poner: Poner, id: string) => ReactNode;
}
/** Texto libre que propone lo que ya usó antes. Con flechas y Enter se escoge; también se puede escribir algo nuevo. */
export function CampoSugerido({ valor, cambiar, sugerencias, ...resto }: { valor: string; cambiar: (v: string) => void; sugerencias: string[]; id: string; required?: boolean; maxLength?: number; placeholder?: string; ref?: Ref<HTMLInputElement>; 'aria-describedby'?: string }) {
  const [abierta, setAbierta] = useState(false);
  const [activa, setActiva] = useState(-1);
  const texto = sinTildes(valor.trim());
  const todas = sugerencias.some((s) => sinTildes(s) === texto); // ya escogida: se muestran las demás
  const lista = sugerencias.filter((s) => !texto || todas || sinTildes(s).includes(texto)).slice(0, 40);
  const ver = abierta && lista.length > 0;
  const escoger = (s: string) => { cambiar(s); setAbierta(false); setActiva(-1); };
  return (
    <span className="sugerido" data-abierto={ver || undefined}>
      <input {...resto} type="text" role="combobox" aria-expanded={ver} aria-controls={`${resto.id}-l`} aria-autocomplete="list" aria-activedescendant={ver && activa >= 0 ? `${resto.id}-l${activa}` : undefined} autoComplete="off" value={valor}
        onFocus={() => setAbierta(true)} onClick={() => setAbierta(true)} onBlur={() => { setAbierta(false); setActiva(-1); }} onChange={(e) => { cambiar(e.target.value); setAbierta(true); setActiva(-1); }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && ver) { e.preventDefault(); e.stopPropagation(); setAbierta(false); }
          if (e.key === 'Enter' && ver && activa >= 0) { e.preventDefault(); escoger(lista[activa]!); }
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && lista.length) { e.preventDefault(); setAbierta(true); setActiva((a) => (e.key === 'ArrowDown' ? (a + 1) % lista.length : a <= 0 ? lista.length - 1 : a - 1)); }
        }} />
      {sugerencias.length > 0 && <ChevronDown size={16} aria-hidden />}
      <ul id={`${resto.id}-l`} role="listbox" aria-label="Lo que ya usó" hidden={!ver} ref={(el) => { if (ver && activa < 0) el?.scrollIntoView({ block: 'nearest' }); }} onMouseDown={(e) => e.preventDefault()}>{lista.map((s, i) => <li key={s} id={`${resto.id}-l${i}`} role="option" aria-selected={i === activa} data-elegida={sinTildes(s) === texto || undefined}
        ref={i === activa ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined} onClick={() => escoger(s)}>{s}</li>)}</ul>
    </span>
  );
}
const sinTildes = (t: string) => t.toLocaleLowerCase('es').normalize('NFD').replace(/\p{M}/gu, '');
type Poner = (n: string, x: unknown) => void;
/** Contraseña con botón para verla. Con `igual` dice, mientras se escribe, si coincide con la otra. */
function CampoClave({ id, valor, igual, cambiar, ...resto }: { id: string; valor: string; igual?: string; cambiar: (v: string) => void; autoComplete: string; maxLength: number; required: boolean; 'aria-describedby'?: string }) {
  const [ver, setVer] = useState(false);
  const distinta = igual !== undefined && valor !== igual;
  const nueva = resto.autoComplete === 'new-password' && igual === undefined;
  const fuerza = fuerzaDe(valor);
  return <>
    <span className="clave"><input {...resto} id={id} type={ver ? 'text' : 'password'} value={valor} ref={(el) => el?.setCustomValidity(valor && distinta ? 'Las contraseñas no coinciden.' : nueva && valor && fuerza === 'débil' ? `La contraseña ${REQUISITOS.find((r) => !r.cumple(valor))!.falta}.` : '')} aria-invalid={valor && distinta ? true : undefined} autoCapitalize="none" spellCheck={false} onChange={(e) => cambiar(e.target.value)} />
      <button type="button" className="icono" onClick={() => setVer(!ver)} aria-label={ver ? 'Ocultar la contraseña' : 'Ver la contraseña'} aria-pressed={ver}>{ver ? <EyeOff size={17} /> : <Eye size={17} />}</button></span>
    {nueva && <div className="fuerza" data-fuerza={valor ? fuerza : undefined}>
      <span className="fuerza-barra" aria-hidden><i /><i /><i /></span>
      <small role="status">{valor ? <>Contraseña <b>{fuerza}</b>{fuerza === 'regular' && '. Con 14 caracteres o más queda fuerte.'}</> : 'Debe llevar:'}</small>
      <ul>{REQUISITOS.map((r) => { const si = r.cumple(valor); return <li key={r.texto} data-cumple={si || undefined}>{si ? <Check size={14} aria-hidden /> : <Circle size={10} aria-hidden />}{r.texto}<span className="oculto">{si ? ', cumple' : ', falta'}</span></li>; })}</ul></div>}
    {igual !== undefined && valor && <small role="status" className={distinta ? 'negativo' : 'positivo'}>{distinta ? 'Las contraseñas no coinciden' : 'Las contraseñas coinciden'}</small>}
  </>;
}
export function Formulario({ campos, inicial, guardar, boton, ocupado, cerrar, extra, borrar, alCambiar, cabeza }: {
  campos: Campo[]; inicial: Valores; guardar: (v: Valores) => void; boton: string | ((v: Valores) => string); ocupado?: boolean; cerrar?: () => void; extra?: (v: Valores) => ReactNode; borrar?: () => void;
  alCambiar?: (v: Valores, n: string) => Valores; cabeza?: (v: Valores, poner: Poner, id: string) => ReactNode;
}) {
  const [v, setV] = useState(inicial);
  const base = useId();
  const poner = (n: string, x: unknown) => setV((a) => { const nuevo = { ...a, [n]: x }; return alCambiar ? alCambiar(nuevo, n) : nuevo; });
  const dibujar = (c: Campo) => {
          const id = `${base}-${c.n}`;
          if (c.t === 'propio') return <div key={c.n}>{c.ver?.(v, poner, id)}</div>;
          const x = v[c.n];
          const op = typeof c.op === 'function' ? c.op(v) : c.op ?? [];
          const ayuda = typeof c.ayuda === 'function' ? c.ayuda(v) : c.ayuda;
          const comun = { id, required: !c.opcional, 'aria-describedby': ayuda ? `${id}-a` : undefined };
          const grupo = c.t === 'segmento' || c.t === 'color' || c.t === 'icono';
          const control = (() => {
            switch (c.t) {
              case 'monto': return <CampoMonto id={id} valor={x as number} cambiar={(m) => poner(c.n, m)} moneda={c.moneda?.(v) ?? (v.moneda as Moneda) ?? 'CRC'} grande={c.grande} requerido={!c.opcional} />;
              case 'numero': return <input {...comun} type="number" inputMode="decimal" step={c.paso ?? 'any'} min={0} max={c.max} value={x as number} onChange={(e) => poner(c.n, e.target.value === '' ? '' : Number(e.target.value))} />;
              case 'dia': return <input {...comun} type="number" inputMode="numeric" min={c.min ?? (c.opcional ? 0 : 1)} max={c.max ?? 31} value={x ? x as number : ''} onChange={(e) => poner(c.n, Number(e.target.value))} />;
              case 'fecha': case 'mes': return <CampoFecha {...comun} tipo={c.t} valor={(x as string) ?? ''} cambiar={(f) => poner(c.n, f)} />;
              case 'hora': return <input {...comun} type="time" value={(x as string) ?? ''} onChange={(e) => poner(c.n, e.target.value)} />;
              case 'nota': return <textarea {...comun} rows={2} maxLength={500} value={x as string} onChange={(e) => poner(c.n, e.target.value)} />;
              case 'lista': return <select {...comun} value={String(x ?? '')} onChange={(e) => { const o = op.find(([k]) => String(k) === e.target.value); poner(c.n, o && o[0] !== '' ? o[0] : null); }}><ListaOpciones op={op} /></select>;
              case 'segmento': return <div className="pestanas llena">{op.map(([k, t]) => <button key={k} type="button" aria-pressed={x === k} onClick={() => poner(c.n, k)}>{t}</button>)}</div>;
              case 'color': return <div className="colores">{[1, 2, 3, 4, 5, 6, 7, 0].map((k) => <button key={k} type="button" className="ficha" data-color={k} aria-pressed={x === k} aria-label={['Gris', 'Azul', 'Naranja', 'Verde', 'Amarillo', 'Rojo', 'Celeste', 'Morado'][k]} onClick={() => poner(c.n, k)} />)}</div>;
              case 'icono': return <div className="colores">{Object.entries(ICONOS).map(([k, I]) => <button key={k} type="button" className="ficha" data-color={x === k ? v.color as number : 'no'} aria-pressed={x === k} aria-label={k} onClick={() => poner(c.n, k)}><I size={17} /></button>)}</div>;
              case 'clave': return <CampoClave {...comun} valor={x as string} igual={c.igualA ? v[c.igualA] as string : undefined} autoComplete={c.auto ?? 'off'}  maxLength={c.max ?? 120} cambiar={(t) => poner(c.n, t)} />;
              default: return c.sugerencias ? <CampoSugerido {...comun} sugerencias={c.sugerencias} maxLength={c.max ?? 120} valor={x as string} cambiar={(t) => poner(c.n, t)} /> : <input {...comun} type={c.t === 'correo' ? 'email' : 'text'} maxLength={c.max ?? 120} autoComplete={c.auto ?? 'off'} value={x as string} onChange={(e) => poner(c.n, e.target.value)} />;
            }
          })();
          if (c.t === 'si') return <label key={c.n} className="interruptor"><input type="checkbox" checked={Boolean(x)} onChange={(e) => poner(c.n, e.target.checked)} /><span><b>{c.e}</b>{ayuda && <small>{ayuda}</small>}</span></label>;
          return (
            <div key={c.n} className="campo" data-media={c.media || undefined} role={grupo ? 'group' : undefined} aria-labelledby={grupo ? `${id}-e` : undefined}>
              {grupo ? <span className="rotulo" id={`${id}-e`}>{c.e}</span> : <label htmlFor={id}>{c.e}{c.opcional && c.t !== 'lista' && <i> (opcional)</i>}</label>}
              {control}{ayuda && <small id={`${id}-a`}>{ayuda}</small>}
            </div>
          );
  };
  const visibles = campos.filter((c) => !c.si || c.si(v));
  const mas = visibles.filter((c) => c.mas);
  return (
    <form onSubmit={(e) => { e.preventDefault(); guardar(v); }}>
      {cabeza?.(v, poner, base)}
      <div className="cuerpo campos">
        {visibles.filter((c) => !c.mas).map(dibujar)}
        {extra?.(v)}
        {mas.length > 0 && <details className="mas-detalles" open={mas.some((c) => inicial[c.n] && !['comercio', 'moneda'].includes(c.n))}><summary>Más detalles</summary><div className="campos">{mas.map(dibujar)}</div></details>}
      </div>
      <footer>
        {borrar && <button type="button" className="boton texto-peligro" onClick={borrar}><Trash2 size={15} aria-hidden />Borrar</button>}
        {cerrar && <button type="button" className="boton" onClick={cerrar}>Cancelar</button>}
        <button type="submit" className="boton primario" disabled={ocupado}>{ocupado ? 'Guardando…' : typeof boton === 'function' ? boton(v) : boton}</button>
      </footer>
    </form>
  );
}
export const opcionesCategoria = (lista: Categoria[] | undefined, actual?: number | null, vacia = 'Sin categoría'): [string | number, string][] =>
  [['', vacia], ...(lista ?? []).filter((c) => c.activo || c.id === actual).map((c): [number, string] => [c.id, c.nombre])];
/** Formas de pago para una lista: efectivo primero, luego las tarjetas y aparte las cuentas. */
export const formasDePago = (cuentas: Cuenta[] | undefined, actual?: number | null, vacia = 'Sin indicar'): Opciones => {
  const orden: TipoCuenta[] = ['efectivo', 'credito', 'debito', 'cuenta', 'sinpe'];
  return [['', vacia], ...(cuentas ?? []).filter((c) => c.activo || c.id === actual).sort((a, b) => orden.indexOf(a.tipo) - orden.indexOf(b.tipo)).map((c): [number, string, string?] => [c.id, c.ultimos4 && !c.nombre.includes(c.ultimos4) ? `${c.nombre} •• ${c.ultimos4}` : c.nombre, c.tipo === 'efectivo' ? undefined : esTarjeta(c.tipo) ? 'Tarjetas' : 'Cuentas'])];
};
/** La principal primero, luego colones (si los usa) y las monedas que la persona agregó. */
export const opcionesMoneda = (tasas: Tasa[] | undefined, principal: Moneda, actual?: Moneda, colones = true): [string, string][] =>
  [...new Set<Moneda>([principal, ...(colones ? ['CRC' as const] : []), ...(tasas ?? []).map((t) => t.moneda), ...(actual ? [actual] : [])])].map((m) => [m, MONEDAS[m][0]]);
export const efectivoDe = (cuentas: Cuenta[] | undefined): number | null => cuentas?.find((c) => c.tipo === 'efectivo')?.id ?? null;
export const QUINCENAS: [number, string][] = [[1, 'I quincena'], [2, 'II quincena']];
/** La quincena se ajusta sola al escribir el día. */
export const diaMandaQuincena = (v: Valores, n: string): Valores => (n === 'dia' && v.dia ? { ...v, quincena: Number(v.dia) <= 15 ? 1 : 2 } : v);
