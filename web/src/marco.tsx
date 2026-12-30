import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router';
import {
  CalendarRange, ChartNoAxesColumn, CircleUserRound, Coins, CreditCard, HandCoins, Handshake, House, Inbox, Landmark, CalendarCheck, CalendarClock, MapPin, ScrollText, LogOut, Menu, PanelLeftClose, PanelLeftOpen, PiggyBank, Plus, Scale, ShoppingBasket, ShieldCheck, Smartphone, Tags, Vault, Wallet, X, type LucideIcon,
} from 'lucide-react';
import { usar, usarAccion } from './api.ts';
import { EditorMovimiento } from './pages/movimiento-editor.tsx';
import type { Usuario } from './tipos.ts';
import { Inactividad, salir } from './ui/inactividad.tsx';
import { Recorrido } from './ui/recorrido.tsx';

const GRUPOS: [string, [string, string, LucideIcon][]][] = [
  ['', [['/', 'Resumen', House], ['/plan', 'Presupuesto', CalendarRange], ['/pagos', 'Pagos que vienen', CalendarClock], ['/por-aprobar', 'Wallet', Inbox], ['/tarjetas', 'Tarjetas', CreditCard], ['/listas', 'Listas de compras', ShoppingBasket], ['/cuentas', 'Cuentas', Landmark]]],
  ['Planificación', [['/catalogos/ingresos', 'Ingresos fijos', Wallet], ['/catalogos/gastos', 'Gastos fijos', CalendarCheck], ['/salarios', 'Salarios', HandCoins], ['/ahorros', 'Ahorros', PiggyBank], ['/guardado', 'Dinero guardado', Vault], ['/prestado', 'Dinero prestado', Handshake], ['/deudas', 'Deudas', Scale], ['/reportes', 'Reportes', ChartNoAxesColumn]]],
  ['Configuración', [['/catalogos/categorias', 'Categorías', Tags], ['/monedas', 'Monedas', Coins], ['/iphone', 'Conectar iPhone', Smartphone]]],
];
const ADMIN: [string, string, LucideIcon][] = [['/admin', 'Personas', ShieldCheck], ['/admin/accesos', 'Accesos', MapPin], ['/admin/bitacora', 'Bitácora', ScrollText]];
export const Logo = ({ grande }: { grande?: boolean }) => (
  <span className="logo"><img src={grande ? '/logo.svg' : '/icono.svg'} alt="" /><span>Quioro<small>Finanzas</small></span></span>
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
          <button type="button" className="mas" onClick={() => setNuevo(true)} aria-label="Anotar movimiento"><i><Plus size={24} aria-hidden /></i><span>Anotar</span></button>
          {enlace(['/listas', 'Listas', ShoppingBasket])}
          <button type="button" onClick={() => setMenu(true)} aria-expanded={menu}><Menu size={19} aria-hidden /><span>Más</span>{porAprobar > 0 && <em className="contador" title="Compras por aprobar">{porAprobar}</em>}</button></>}
      </nav>
      {pendientes?.recorrido && !visto && <Recorrido cerrar={cerrarRecorrido} />}
      <Inactividad />
      {nuevo && <EditorMovimiento cerrar={() => setNuevo(false)} />}
    </div>
  );
}
