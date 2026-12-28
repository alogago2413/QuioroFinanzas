import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  Banknote, BookOpen, Car, ChevronLeft, ChevronRight, CreditCard, Dumbbell, Gift, HeartPulse, House, Landmark, PawPrint, Plane, ReceiptText, Repeat, Shirt, ShoppingBag, ShoppingCart,
  Smartphone, Tag, Ticket, Utensils, X, type LucideIcon,
} from 'lucide-react';
import { formatoDinero, leerMonto, MONEDAS, simbolo, type Moneda } from '../../../shared/dinero.ts';
import { nombreMes, sumarMeses } from '../../../shared/fechas.ts';
import type { Categoria, Cuenta, Tasa, TipoCuenta } from '../tipos.ts';
import { usarAvisos } from './avisos.ts';

export const ICONOS: Record<string, LucideIcon> = {
  etiqueta: Tag, casa: House, recibo: ReceiptText, carrito: ShoppingCart, carro: Car, cubiertos: Utensils, salud: HeartPulse, libro: BookOpen, boleto: Ticket, bolsa: ShoppingBag,
  repetir: Repeat, tarjeta: CreditCard, avion: Plane, regalo: Gift, mascota: PawPrint, ropa: Shirt, deporte: Dumbbell,
};
export const ICONO_CUENTA: Record<TipoCuenta, LucideIcon> = { credito: CreditCard, debito: CreditCard, cuenta: Landmark, efectivo: Banknote, sinpe: Smartphone };
export const TIPO_CUENTA: Record<TipoCuenta, string> = { credito: 'Tarjeta de crédito', debito: 'Tarjeta de débito', cuenta: 'Cuenta bancaria', efectivo: 'Efectivo', sinpe: 'SINPE Móvil' };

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
  return <div className="vacio"><svg viewBox="0 0 120 40" width="96" aria-hidden><path d="M4 14c14-14 24-14 38 0s24 14 38 0 24-14 36 0M4 30c14-14 24-14 38 0s24 14 38 0 24-14 36 0" /></svg><h3>{titulo}</h3>{children && <p>{children}</p>}{accion}</div>;
}
export function Encabezado({ titulo, bajada, antes, children }: { titulo: string; bajada?: ReactNode; antes?: ReactNode; children?: ReactNode }) {
  useEffect(() => { document.title = `${titulo} · Caudal`; }, [titulo]);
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
  return <div className="avisos" role="status" aria-live="polite">{usarAvisos().map((a) => <div key={a.id} className="aviso" data-tono={a.tono}>{a.texto}</div>)}</div>;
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

/* Formulario a partir de una descripción de campos: todas las ventanas de la aplicación se ven y validan igual. */
export type Valores = Record<string, unknown>;
export type Opciones = [string | number, string][];
export interface Campo {
  n: string; e: string;
  t: 'texto' | 'monto' | 'numero' | 'fecha' | 'mes' | 'dia' | 'lista' | 'segmento' | 'si' | 'nota' | 'color' | 'icono' | 'correo' | 'clave' | 'hora' | 'propio';
  op?: Opciones | ((v: Valores) => Opciones); ayuda?: ReactNode; opcional?: boolean; si?: (v: Valores) => boolean; media?: boolean; grande?: boolean; max?: number; paso?: number; auto?: string;
  /** Debe repetir lo escrito en este otro campo. */ igualA?: string;
  /** Va dentro de «Más detalles». */ mas?: boolean;
  /** Control a la medida, para `t: 'propio'`. */ ver?: (v: Valores, poner: Poner, id: string) => ReactNode;
}
type Poner = (n: string, x: unknown) => void;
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
          const comun = { id, required: !c.opcional, 'aria-describedby': c.ayuda ? `${id}-a` : undefined };
          const grupo = c.t === 'segmento' || c.t === 'color' || c.t === 'icono';
          const control = (() => {
            switch (c.t) {
              case 'monto': return <CampoMonto id={id} valor={x as number} cambiar={(m) => poner(c.n, m)} moneda={(v.moneda as Moneda) ?? 'CRC'} grande={c.grande} requerido={!c.opcional} />;
              case 'numero': return <input {...comun} type="number" inputMode="decimal" step={c.paso ?? 'any'} min={0} max={c.max} value={x as number} onChange={(e) => poner(c.n, e.target.value === '' ? '' : Number(e.target.value))} />;
              case 'dia': return <input {...comun} type="number" inputMode="numeric" min={c.opcional ? 0 : 1} max={31} value={x ? x as number : ''} onChange={(e) => poner(c.n, Number(e.target.value))} />;
              case 'fecha': case 'mes': case 'hora': return <input {...comun} type={{ fecha: 'date', mes: 'month', hora: 'time' }[c.t]} value={(x as string) ?? ''} onChange={(e) => poner(c.n, e.target.value)} />;
              case 'nota': return <textarea {...comun} rows={2} maxLength={500} value={x as string} onChange={(e) => poner(c.n, e.target.value)} />;
              case 'lista': return <select {...comun} value={String(x ?? '')} onChange={(e) => { const o = op.find(([k]) => String(k) === e.target.value); poner(c.n, o && o[0] !== '' ? o[0] : null); }}>{op.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>;
              case 'segmento': return <div className="pestanas llena">{op.map(([k, t]) => <button key={k} type="button" aria-pressed={x === k} onClick={() => poner(c.n, k)}>{t}</button>)}</div>;
              case 'color': return <div className="colores">{[1, 2, 3, 4, 5, 6, 7, 0].map((k) => <button key={k} type="button" className="ficha" data-color={k} aria-pressed={x === k} aria-label={['Gris', 'Azul', 'Naranja', 'Verde', 'Amarillo', 'Rojo', 'Celeste', 'Morado'][k]} onClick={() => poner(c.n, k)} />)}</div>;
              case 'icono': return <div className="colores">{Object.entries(ICONOS).map(([k, I]) => <button key={k} type="button" className="ficha" data-color={x === k ? v.color as number : 'no'} aria-pressed={x === k} aria-label={k} onClick={() => poner(c.n, k)}><I size={17} /></button>)}</div>;
              default: return <input {...comun} ref={c.igualA ? (el) => el?.setCustomValidity(x && x !== v[c.igualA!] ? 'Las contraseñas no coinciden.' : '') : undefined} type={{ texto: 'text', correo: 'email', clave: 'password' }[c.t as 'texto']} maxLength={c.max ?? 120} minLength={c.t === 'clave' && c.auto === 'new-password' ? 10 : undefined} autoComplete={c.auto ?? 'off'} value={x as string} onChange={(e) => poner(c.n, e.target.value)} />;
            }
          })();
          if (c.t === 'si') return <label key={c.n} className="interruptor"><input type="checkbox" checked={Boolean(x)} onChange={(e) => poner(c.n, e.target.checked)} /><span><b>{c.e}</b>{c.ayuda && <small>{c.ayuda}</small>}</span></label>;
          return (
            <div key={c.n} className="campo" data-media={c.media || undefined} role={grupo ? 'group' : undefined} aria-labelledby={grupo ? `${id}-e` : undefined}>
              {grupo ? <span className="rotulo" id={`${id}-e`}>{c.e}</span> : <label htmlFor={id}>{c.e}{c.opcional && c.t !== 'lista' && <i> (opcional)</i>}</label>}
              {control}{c.ayuda && <small id={`${id}-a`}>{c.ayuda}</small>}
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
        {mas.length > 0 && <details className="mas-detalles" open={mas.some((c) => inicial[c.n] && c.n !== 'comercio')}><summary>Más detalles</summary><div className="campos">{mas.map(dibujar)}</div></details>}
      </div>
      <footer>
        {borrar && <button type="button" className="boton texto-peligro" onClick={borrar}>Borrar</button>}
        {cerrar && <button type="button" className="boton" onClick={cerrar}>Cancelar</button>}
        <button type="submit" className="boton primario" disabled={ocupado}>{ocupado ? 'Guardando…' : typeof boton === 'function' ? boton(v) : boton}</button>
      </footer>
    </form>
  );
}
export const opcionesCategoria = (lista: Categoria[] | undefined, actual?: number | null, vacia = 'Sin categoría'): [string | number, string][] =>
  [['', vacia], ...(lista ?? []).filter((c) => c.activo || c.id === actual).map((c): [number, string] => [c.id, c.nombre])];
/** Formas de pago para una lista: efectivo primero, luego tarjetas y cuentas. */
export const formasDePago = (cuentas: Cuenta[] | undefined, actual?: number | null, vacia = 'Sin indicar'): [string | number, string][] => {
  const orden: TipoCuenta[] = ['efectivo', 'credito', 'debito', 'cuenta', 'sinpe'];
  return [['', vacia], ...(cuentas ?? []).filter((c) => c.activo || c.id === actual).sort((a, b) => orden.indexOf(a.tipo) - orden.indexOf(b.tipo)).map((c): [number, string] => [c.id, c.nombre])];
};
/** Colones más las monedas que la persona configuró. */
export const opcionesMoneda = (tasas: Tasa[] | undefined, actual?: Moneda): [string, string][] =>
  [...new Set<Moneda>(['CRC', ...(tasas ?? []).map((t) => t.moneda), ...(actual ? [actual] : [])])].map((m) => [m, MONEDAS[m][0]]);
export const efectivoDe = (cuentas: Cuenta[] | undefined): number | null => cuentas?.find((c) => c.tipo === 'efectivo')?.id ?? null;
export const QUINCENAS: [number, string][] = [[1, 'I quincena'], [2, 'II quincena']];
/** La quincena se ajusta sola al escribir el día. */
export const diaMandaQuincena = (v: Valores, n: string): Valores => (n === 'dia' && v.dia ? { ...v, quincena: Number(v.dia) <= 15 ? 1 : 2 } : v);
