import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router';
import {
  CalendarRange, ChartNoAxesColumn, CircleUserRound, Coins, CreditCard, HandCoins, Handshake, House, Inbox, Landmark, CalendarCheck, MapPin, ScrollText, LogOut, Menu, PanelLeftClose, PanelLeftOpen, PiggyBank, Plus, Scale, ShoppingBasket, ShieldCheck, Smartphone, Tags, Vault, Wallet, X, type LucideIcon,
} from 'lucide-react';
import { usar, usarAccion } from './api.ts';
import { EditorMovimiento } from './pages/movimiento-editor.tsx';
import type { Usuario } from './tipos.ts';
import { Inactividad, salir } from './ui/inactividad.tsx';
import { Recorrido } from './ui/recorrido.tsx';

const GRUPOS: [string, [string, string, LucideIcon][]][] = [
  ['', [['/', 'Resumen', House], ['/plan', 'Presupuesto', CalendarRange], ['/por-aprobar', 'Wallet', Inbox], ['/tarjetas', 'Tarjetas', CreditCard], ['/listas', 'Listas de compras', ShoppingBasket], ['/cuentas', 'Cuentas', Landmark]]],
  ['Planificación', [['/catalogos/ingresos', 'Ingresos fijos', Wallet], ['/catalogos/gastos', 'Gastos fijos', CalendarCheck], ['/salarios', 'Salarios', HandCoins], ['/ahorros', 'Ahorros', PiggyBank], ['/guardado', 'Dinero guardado', Vault], ['/prestado', 'Dinero prestado', Handshake], ['/deudas', 'Deudas', Scale], ['/reportes', 'Reportes', ChartNoAxesColumn]]],
  ['Configuración', [['/catalogos/categorias', 'Categorías', Tags], ['/monedas', 'Monedas', Coins], ['/iphone', 'Conectar iPhone', Smartphone]]],
];
const ADMIN: [string, string, LucideIcon][] = [['/admin', 'Personas', ShieldCheck], ['/admin/accesos', 'Accesos', MapPin], ['/admin/bitacora', 'Bitácora', ScrollText]];
const TUCAN = <><path className="pico" d="M29 17C46 14 57 23 57 38C52 33 43 32 30 33Z" /><path className="bajo" d="M31 36C42 35 49 36 53 40C46 43 38 44 30 43Z" /><path className="cabeza" d="M26 15A15 15 0 0 1 33 43C33 49 29 53 22 55H9V32A17 17 0 0 1 26 15Z" /><circle className="oscuro" cx="25" cy="28" r="3.6" /></>;
/** El tucán grande de la entrada, asomado entre hojas. */
export const Tucan = () => <svg className="tucan" viewBox="0 0 120 84" aria-hidden><path className="hoja" d="M4 84C-2 52 12 26 42 14C46 44 34 70 4 84Z" /><path className="hoja clara" d="M120 84C92 82 76 68 72 44C98 44 116 58 120 84Z" /><path className="nervio" d="M4 84C14 56 26 34 42 14M120 84C104 66 90 54 72 44" /><g transform="translate(12 -8) scale(1.68)">{TUCAN}<circle className="cabeza" cx="26.200" cy="26.800" r="1" /></g></svg>;
export const Logo = () => (
  <span className="logo"><svg viewBox="0 0 64 64" width="42" aria-hidden><rect width="64" height="64" rx="16" />{TUCAN}</svg><span>Quioro<small>Finanzas</small></span></span>
);

export function Marco({ usuario, children }: { usuario: Usuario; children: ReactNode }) {
  const [menu, setMenu] = useState(false);
  const [nuevo, setNuevo] = useState(false);
  // Angosto: solo iconos. Queda como la persona lo dejó en este equipo.
  const [angosto, setAngosto] = useState(() => localStorage.getItem('quioro-menu') === 'angosto');
  const cambiarAncho = () => { localStorage.setItem('quioro-menu', angosto ? 'ancho' : 'angosto'); setAngosto(!angosto); };
  const admin = usuario.rol === 'superadmin'; // administra cuentas; no lleva finanzas propias
  const pendientes = usar<{ por_aprobar: number; recorrido: boolean }>('/pendientes', !admin, 60_000).data;
  const porAprobar = pendientes?.por_aprobar ?? 0;
  const [visto, setVisto] = useState(false);
  const accion = usarAccion();
  const cerrarRecorrido = () => { setVisto(true); accion.mutate({ ruta: '/perfil/recorrido', metodo: 'PUT' }); };
  const { pathname } = useLocation();
  useEffect(() => { setMenu(false); window.scrollTo(0, 0); }, [pathname]);
  const enlace = ([a, t, I]: [string, string, LucideIcon]) => <NavLink key={a} to={a} end={a === '/' || a === '/admin'} title={angosto ? t : undefined}><I size={18} aria-hidden /><span>{t}</span>{a === '/por-aprobar' && porAprobar > 0 && <em className="contador" title="Por aprobar">{porAprobar}</em>}</NavLink>;
  return (
    <div className="marco" data-angosto={angosto || undefined}>
      <a className="saltar" href="#contenido">Ir al contenido</a>
      <aside className="lado" data-abierto={menu || undefined}>
        <div className="lado-alto"><Logo /><button type="button" className="icono solo-movil" onClick={() => setMenu(false)} aria-label="Cerrar menú"><X size={20} /></button><button type="button" className="icono solo-escritorio" onClick={cambiarAncho} aria-label={angosto ? 'Abrir el menú' : 'Encoger el menú'} title={angosto ? 'Abrir el menú' : 'Encoger el menú'}>{angosto ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}</button></div>
        <nav aria-label="Principal">
          {(admin ? [] : GRUPOS).map(([g, lista]) => <div key={g}>{g && <h2><span>{g}</span></h2>}{lista.map(enlace)}</div>)}
          {admin && <div>{ADMIN.map(enlace)}</div>}
        </nav>
        {!admin && <button type="button" className="boton primario solo-escritorio" onClick={() => setNuevo(true)} title={angosto ? 'Anotar movimiento' : undefined}><Plus size={18} aria-hidden /><span>Anotar movimiento</span></button>}
        <div className="lado-pie">
          {enlace(['/cuenta', usuario.nombre, CircleUserRound])}
          <button type="button" onClick={() => salir()} title={angosto ? 'Salir' : undefined}><LogOut size={18} aria-hidden /><span>Salir</span></button>
        </div>
      </aside>
      <header className="marca-movil"><Logo /></header>
      <main id="contenido">{children}</main>
      <nav className="abajo" aria-label="Accesos rápidos">
        {admin ? <>{ADMIN.map(enlace)}{enlace(['/cuenta', 'Mi perfil', CircleUserRound])}<button type="button" onClick={() => salir()}><LogOut size={19} aria-hidden /><span>Salir</span></button></> : <>
          {enlace(['/', 'Resumen', House])}{enlace(['/plan', 'Presupuesto', CalendarRange])}
          <button type="button" className="mas" onClick={() => setNuevo(true)} aria-label="Anotar movimiento"><Plus size={26} /></button>
          {enlace(['/listas', 'Listas', ShoppingBasket])}
          <button type="button" onClick={() => setMenu(true)} aria-expanded={menu}><Menu size={19} aria-hidden /><span>Más</span>{porAprobar > 0 && <em className="contador" title="Compras por aprobar">{porAprobar}</em>}</button></>}
      </nav>
      {pendientes?.recorrido && !visto && <Recorrido cerrar={cerrarRecorrido} />}
      <Inactividad />
      {nuevo && <EditorMovimiento cerrar={() => setNuevo(false)} />}
    </div>
  );
}
