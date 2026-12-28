import { useState } from 'react';
import { Link } from 'react-router';
import { Check, Smartphone, Undo2, X } from 'lucide-react';
import { fechaLarga, hoy } from '../../../shared/fechas.ts';
import type { Moneda } from '../../../shared/dinero.ts';
import { usar, usarAccion } from '../api.ts';
import { SIN_ASIGNAR, camposDestino, cambioDestino, cuerpoDestino, usarDestinos, type Destino } from '../destino.ts';
import type { Categoria, CompraWallet, Cuenta } from '../tipos.ts';
import { Carga, Dinero, Encabezado, formasDePago, Formulario, IconoCategoria, Pestanas, Vacio, Ventana } from '../ui/base.tsx';

function Aprobar({ w, destinos, cerrar }: { w: CompraWallet; destinos: Destino[]; cerrar: () => void }) {
  const categorias = usar<Categoria[]>('/categorias');
  const cuentas = usar<Cuenta[]>('/cuentas');
  const accion = usarAccion();
  const titulo = w.tipo === 'gasto' ? 'Aprobar compra' : 'Aprobar devolución';
  if (!categorias.data || !cuentas.data) return <Ventana titulo={titulo} cerrar={cerrar}><Carga error={categorias.error ?? cuentas.error} /></Ventana>;
  return (
    <Ventana titulo={titulo} cerrar={cerrar}>
      <Formulario boton="Aprobar" cerrar={cerrar} ocupado={accion.isPending} alCambiar={cambioDestino(destinos, w.categoria_id)}
        cabeza={() => <div className="cabeza" data-tono={w.tipo === 'gasto' ? 'sale' : 'entra'}><p className="cifra"><Dinero v={w.monto} m={w.moneda} /></p><b>{w.comercio}</b><small>{fechaLarga(w.fecha)}{w.hora && `, ${w.hora}`}</small></div>}
        inicial={{ tipo: w.tipo, comercio: w.comercio, cuenta_id: w.cuenta_id, nota: '', recordar: true, ...SIN_ASIGNAR }}
        campos={[...camposDestino(destinos, categorias.data),
          { n: 'cuenta_id', e: 'Pagado con', t: 'lista', opcional: true, op: formasDePago(cuentas.data, w.cuenta_id) },
          { n: 'recordar', e: 'Recordar este comercio', t: 'si', ayuda: 'La próxima vez, al escoger un presupuesto se propone la línea de esta categoría.', si: (v) => w.tipo === 'gasto' && (v.presupuesto !== 'no' || Boolean(v.categoria_id)) },
          { n: 'comercio', e: 'Cambiar el nombre del comercio', t: 'texto', mas: true }, { n: 'nota', e: 'Nota', t: 'nota', opcional: true, mas: true }]}
        guardar={(v) => accion.mutate({ ruta: `/wallet/${w.id}/aprobar`, listo: 'Compra aprobada', cuerpo: { comercio: v.comercio, cuenta_id: v.cuenta_id, nota: v.nota, recordar: Boolean(v.recordar), ...cuerpoDestino(v) } }, { onSuccess: cerrar })} />
    </Ventana>
  );
}

/** Lo que mandó Apple Wallet y espera una decisión, en su propia página. */
export default function ComprasWallet() {
  const [estado, setEstado] = useState<'pendiente' | 'rechazada'>('pendiente');
  const [abrir, setAbrir] = useState<CompraWallet | null>(null);
  const pendientes = usar<CompraWallet[]>('/wallet?estado=pendiente');
  const rechazadas = usar<CompraWallet[]>('/wallet?estado=rechazada', estado === 'rechazada');
  const destinos = usarDestinos();
  const categorias = usar<Categoria[]>('/categorias');
  const cuentas = usar<Cuenta[]>('/cuentas');
  const accion = usarAccion();
  const { data, error } = estado === 'pendiente' ? pendientes : rechazadas;
  const totales = [...Map.groupBy(pendientes.data ?? [], (w) => w.moneda)].map(([m, l]): [Moneda, number] => [m, l.reduce((t, w) => t + (w.tipo === 'gasto' ? w.monto : -w.monto), 0)]);
  const cuantas = pendientes.data?.length ?? 0;
  return (
    <>
      <Encabezado titulo="Compras de Wallet" bajada="Lo que pagó con el iPhone. No cuenta en nada hasta que usted lo apruebe."><Link className="boton" to="/iphone"><Smartphone size={16} aria-hidden />Conexión con el iPhone</Link></Encabezado>
      {cuantas > 0 && <div className="kpis"><div data-tono="heroe"><span className="rot">Por aprobar</span><span className="valor">{totales.map(([m, t], i) => <span key={m}>{i > 0 && ' + '}<Dinero v={t} m={m} /></span>)}</span><small>{cuantas} {cuantas === 1 ? 'compra' : 'compras'}</small></div></div>}
      <div className="barra-filtros"><Pestanas etiqueta="Mostrar" valor={estado} cambiar={setEstado} opciones={[['pendiente', cuantas ? `Por aprobar (${cuantas})` : 'Por aprobar'], ['rechazada', 'Rechazadas']]} /></div>
      {!data || !destinos.data ? <Carga error={error ?? destinos.error} /> : (
        <section className="panel tablero">
          {data.length === 0 && (estado === 'rechazada' ? <Vacio titulo="No hay compras rechazadas">Las que rechace quedan aquí, por si fue un error.</Vacio> : <Vacio titulo="No hay compras por aprobar" accion={<Link className="boton" to="/movimientos">Ver movimientos</Link>}>Lo que pague con Apple Wallet aparece aquí.</Vacio>)}
          {[...Map.groupBy(data, (w) => w.fecha)].map(([fecha, lista]) => (
            <section key={fecha}><div className="mov-dia"><h3>{fecha === hoy() ? 'Hoy' : fechaLarga(fecha)}</h3></div>
              <ul className="compras">{lista.map((w) => (
                <li key={w.id}><IconoCategoria c={categorias.data?.find((c) => c.id === w.categoria_id)} />
                  <span className="crece"><b>{w.comercio}</b><small>{[w.tipo === 'ingreso' && 'Devolución', w.hora, cuentas.data?.find((c) => c.id === w.cuenta_id)?.nombre].filter(Boolean).join(', ')}</small></span>
                  <b><Dinero v={w.tipo === 'gasto' ? -w.monto : w.monto} m={w.moneda} signo tono={w.tipo === 'ingreso' ? 'positivo' : undefined} /></b>
                  <span className="acciones">{estado === 'rechazada'
                    ? <button type="button" className="boton chico" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: `/wallet/${w.id}/recuperar`, listo: 'Vuelve a estar por aprobar' })}><Undo2 size={15} aria-hidden />Recuperar</button>
                    : <><button type="button" className="boton chico" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: `/wallet/${w.id}/rechazar`, listo: 'Compra rechazada' })}><X size={15} aria-hidden />Rechazar</button><button type="button" className="boton primario chico" onClick={() => setAbrir(w)}><Check size={15} aria-hidden />Aprobar</button></>}</span></li>
              ))}</ul></section>))}
        </section>
      )}
      {abrir && destinos.data && <Aprobar w={abrir} destinos={destinos.data} cerrar={() => setAbrir(null)} />}
    </>
  );
}
