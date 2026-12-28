import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router';
import {
  CalendarRange, ChartNoAxesColumn, CircleUserRound, Coins, CreditCard, HandCoins, Handshake, House, Inbox, Landmark, CalendarCheck, Menu, PiggyBank, Plus, ReceiptText, ShoppingBasket, ShieldCheck, Smartphone, Tags, Vault, Wallet, X, type LucideIcon,
} from 'lucide-react';
import { usar } from './api.ts';
import { EditorMovimiento } from './pages/movimiento-editor.tsx';
import type { Usuario } from './tipos.ts';

const GRUPOS: [string, [string, string, LucideIcon][]][] = [
  ['', [['/', 'Resumen', House], ['/movimientos', 'Movimientos', ReceiptText], ['/por-aprobar', 'Wallet', Inbox], ['/tarjetas', 'Tarjetas', CreditCard], ['/plan', 'Presupuesto', CalendarRange], ['/listas', 'Listas de compras', ShoppingBasket]]],
  ['Planificación', [['/catalogos/ingresos', 'Ingresos fijos', Wallet], ['/catalogos/gastos', 'Gastos fijos', CalendarCheck], ['/salarios', 'Salarios', HandCoins], ['/ahorros', 'Ahorros', PiggyBank], ['/guardado', 'Dinero guardado', Vault], ['/prestado', 'Dinero prestado', Handshake], ['/deudas', 'Deudas', Landmark], ['/reportes', 'Reportes', ChartNoAxesColumn]]],
  ['Configuración', [['/catalogos/categorias', 'Categorías', Tags], ['/monedas', 'Monedas', Coins], ['/iphone', 'Conectar iPhone', Smartphone]]],
];
export const Logo = () => (
  <span className="logo"><svg viewBox="0 0 64 64" width="26" aria-hidden><rect width="64" height="64" rx="16" /><path d="M10 25c8-9 14-9 22 0s14 9 22 0" /><path className="b" d="M10 41c8-9 14-9 22 0s14 9 22 0" /></svg>Caudal</span>
);

export function Marco({ usuario, children }: { usuario: Usuario; children: ReactNode }) {
  const [menu, setMenu] = useState(false);
  const [nuevo, setNuevo] = useState(false);
  const admin = usuario.rol === 'superadmin'; // administra cuentas; no lleva finanzas propias
  const porAprobar = usar<{ por_aprobar: number }>('/pendientes', !admin, 60_000).data?.por_aprobar ?? 0;
  const { pathname } = useLocation();
  useEffect(() => { setMenu(false); window.scrollTo(0, 0); }, [pathname]);
  const enlace = ([a, t, I]: [string, string, LucideIcon]) => <NavLink key={a} to={a} end={a === '/'}><I size={18} aria-hidden /><span>{t}</span>{a === '/por-aprobar' && porAprobar > 0 && <em className="contador" title="Por aprobar">{porAprobar}</em>}</NavLink>;
  return (
    <div className="marco">
      <a className="saltar" href="#contenido">Ir al contenido</a>
      <aside className="lado" data-abierto={menu || undefined}>
        <div className="lado-alto"><Logo /><button type="button" className="icono solo-movil" onClick={() => setMenu(false)} aria-label="Cerrar menú"><X size={20} /></button></div>
        {!admin && <button type="button" className="boton primario solo-escritorio" onClick={() => setNuevo(true)}><Plus size={18} aria-hidden />Anotar movimiento</button>}
        <nav aria-label="Principal">
          {(admin ? [] : GRUPOS).map(([g, lista]) => <div key={g}>{g && <h2>{g}</h2>}{lista.map(enlace)}</div>)}
          <div className="lado-pie">
            {admin && enlace(['/admin', 'Administración', ShieldCheck])}
            {enlace(['/cuenta', usuario.nombre, CircleUserRound])}
          </div>
        </nav>
      </aside>
      <main id="contenido">{children}</main>
      <nav className="abajo" aria-label="Accesos rápidos">
        {admin ? <>{enlace(['/admin', 'Administración', ShieldCheck])}{enlace(['/cuenta', 'Mi cuenta', CircleUserRound])}</> : <>
          {enlace(['/', 'Resumen', House])}{enlace(['/plan', 'Presupuesto', CalendarRange])}
          <button type="button" className="mas" onClick={() => setNuevo(true)} aria-label="Anotar movimiento"><Plus size={26} /></button>
          {enlace(['/listas', 'Listas', ShoppingBasket])}
          <button type="button" onClick={() => setMenu(true)} aria-expanded={menu}><Menu size={19} aria-hidden /><span>Más</span>{porAprobar > 0 && <em className="contador" title="Compras por aprobar">{porAprobar}</em>}</button></>}
      </nav>
      {nuevo && <EditorMovimiento cerrar={() => setNuevo(false)} />}
    </div>
  );
}
