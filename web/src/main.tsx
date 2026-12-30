import '@fontsource-variable/hanken-grotesk';
import './estilos.css';
import { QueryClientProvider } from '@tanstack/react-query';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { consultas, usar } from './api.ts';
import { Marco } from './marco.tsx';
import { Acceso } from './pages/acceso.tsx';
import { Inicio } from './pages/inicio.tsx';
import { Plan } from './pages/plan.tsx';
import type { Estado } from './tipos.ts';
import { Avisos, Carga } from './ui/base.tsx';

// Si se publicó otra versión, las páginas viejas ya no existen: se recarga una vez.
window.addEventListener('vite:preloadError', (e) => {
  if (Date.now() - Number(sessionStorage.getItem('recarga') ?? 0) < 10_000) return;
  e.preventDefault();
  sessionStorage.setItem('recarga', String(Date.now()));
  window.location.reload();
});

const Movimientos = lazy(() => import('./pages/movimientos.tsx'));
const ComprasWallet = lazy(() => import('./pages/por-aprobar.tsx'));
const Movimiento = lazy(() => import('./pages/movimiento.tsx'));
const Tarjetas = lazy(() => import('./pages/tarjetas.tsx'));
const Cuentas = lazy(() => import('./pages/cuentas.tsx'));
const Extracto = lazy(() => import('./pages/extracto.tsx'));
const PagosQueVienen = lazy(() => import('./pages/proximos.tsx'));
const Listas = lazy(() => import('./pages/listas.tsx'));
const Catalogos = lazy(() => import('./pages/catalogos.tsx'));
const Salarios = lazy(() => import('./pages/salarios.tsx'));
const Ahorros = lazy(() => import('./pages/ahorros.tsx'));
const Fondos = lazy(() => import('./pages/fondos.tsx'));
const Deudas = lazy(() => import('./pages/deudas.tsx'));
const Prestado = lazy(() => import('./pages/prestado/index.tsx'));
const Reportes = lazy(() => import('./pages/reportes.tsx'));
const Atajos = lazy(() => import('./pages/atajos.tsx'));
const Cuenta = lazy(() => import('./pages/cuenta.tsx'));
const Monedas = lazy(() => import('./pages/monedas.tsx'));
const Admin = lazy(() => import('./pages/admin.tsx'));
const Accesos = lazy(() => import('./pages/admin-registros.tsx').then((m) => ({ default: m.Accesos })));
const Bitacora = lazy(() => import('./pages/admin-registros.tsx').then((m) => ({ default: m.Bitacora })));

function App() {
  const { data, error } = usar<Estado>('/acceso/estado');
  if (!data) return <main className="centro"><Carga error={error} /></main>;
  // El enlace del correo también se abre con la sesión iniciada, como al cambiar de dirección.
  if (!data.usuario || (window.location.hash && ['/confirmar', '/restablecer'].includes(window.location.pathname))) return <Acceso estado={data} />;
  if (data.usuario.rol === 'superadmin') return (
    <Marco usuario={data.usuario}><Suspense fallback={<Carga />}><Routes>
      <Route path="/admin" element={<Admin yo={data.usuario.id} />} />
      <Route path="/admin/accesos" element={<Accesos />} />
      <Route path="/admin/bitacora" element={<Bitacora />} />
      <Route path="/cuenta/:seccion?" element={<Cuenta usuario={data.usuario} />} />
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes></Suspense></Marco>
  );
  return (
    <Marco usuario={data.usuario}>
      <Suspense fallback={<Carga />}>
        <Routes>
          <Route path="/" element={<Inicio nombre={data.usuario.nombre} />} />
          <Route path="/plan/:mes?/:linea?" element={<Plan />} />
          <Route path="/movimientos" element={<Movimientos />} />
          <Route path="/por-aprobar" element={<ComprasWallet />} />
          <Route path="/movimientos/:id" element={<Movimiento />} />
          <Route path="/tarjetas/:id?" element={<Tarjetas />} />
          <Route path="/pagos" element={<PagosQueVienen />} />
          <Route path="/estado-de-cuenta" element={<Extracto />} />
          <Route path="/cuentas/:id?" element={<Cuentas />} />
          <Route path="/listas/:id?" element={<Listas />} />
          <Route path="/catalogos/:cual?" element={<Catalogos />} />
          <Route path="/salarios/:vista?/:id?" element={<Salarios />} />
          <Route path="/ahorros/:id?" element={<Ahorros />} />
          <Route path="/guardado/:id?" element={<Fondos />} />
          <Route path="/prestado/:que?/:id?" element={<Prestado />} />
          <Route path="/deudas/lugar/:lugar" element={<Deudas />} />
          <Route path="/deudas/:id?" element={<Deudas />} />
          <Route path="/reportes" element={<Reportes />} />
          <Route path="/iphone" element={<Atajos />} />
          <Route path="/cuenta/:seccion?" element={<Cuenta usuario={data.usuario} />} />
          <Route path="/monedas" element={<Monedas />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Marco>
  );
}
createRoot(document.getElementById('raiz')!).render(
  <StrictMode><QueryClientProvider client={consultas}><BrowserRouter><App /><Avisos /></BrowserRouter></QueryClientProvider></StrictMode>,
);
