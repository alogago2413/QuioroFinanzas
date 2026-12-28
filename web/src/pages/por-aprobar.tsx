import { useState } from 'react';
import { Link } from 'react-router';
import { Check, Smartphone, Undo2, X } from 'lucide-react';
import { fechaLarga, nombreMes } from '../../../shared/fechas.ts';
import { usar, usarAccion } from '../api.ts';
import { camposDestino, cambioDestino, cuerpoDestino, destinoInicial, usarDestinos, type Destino } from '../destino.ts';
import type { Categoria, CompraWallet, Cuenta } from '../tipos.ts';
import { Carga, Dinero, formasDePago, Formulario, IconoCategoria, Vacio, Ventana } from '../ui/base.tsx';

function Aprobar({ w, destinos, cerrar }: { w: CompraWallet; destinos: Destino[]; cerrar: () => void }) {
  const categorias = usar<Categoria[]>('/categorias');
  const cuentas = usar<Cuenta[]>('/cuentas');
  const accion = usarAccion();
  if (!categorias.data || !cuentas.data) return <Ventana titulo="Aprobar compra" cerrar={cerrar}><Carga error={categorias.error ?? cuentas.error} /></Ventana>;
  return (
    <Ventana titulo={w.tipo === 'gasto' ? 'Aprobar compra' : 'Aprobar devolución'} cerrar={cerrar}>
      <div className="cuerpo resumen-compra"><p className="cifra"><Dinero v={w.monto} m={w.moneda} /></p><small>{fechaLarga(w.fecha)}{w.hora && `, ${w.hora}`}</small></div>
      <Formulario boton="Aprobar" cerrar={cerrar} ocupado={accion.isPending} alCambiar={cambioDestino(destinos)}
        inicial={{ tipo: w.tipo, comercio: w.comercio, cuenta_id: w.cuenta_id, nota: '', recordar: true, ...destinoInicial(destinos, { fecha: w.fecha, tipo: w.tipo, categoria_id: w.categoria_id }) }}
        campos={[...camposDestino(destinos, categorias.data),
          { n: 'comercio', e: 'Comercio', t: 'texto', media: true }, { n: 'cuenta_id', e: 'Pagado con', t: 'lista', opcional: true, media: true, op: formasDePago(cuentas.data, w.cuenta_id) },
          { n: 'nota', e: 'Nota', t: 'nota', opcional: true },
          { n: 'recordar', e: 'Sugerir lo mismo la próxima vez', t: 'si', ayuda: 'Cuando llegue otra compra de este comercio. Siempre tendrá que aprobarla.', si: () => w.tipo === 'gasto' }]}
        guardar={(v) => accion.mutate({ ruta: `/wallet/${w.id}/aprobar`, listo: 'Compra aprobada', cuerpo: { comercio: v.comercio, cuenta_id: v.cuenta_id, nota: v.nota, recordar: Boolean(v.recordar), ...cuerpoDestino(v) } }, { onSuccess: cerrar })} />
    </Ventana>
  );
}

/** Lo que mandó Apple Wallet y espera una decisión. */
export function PorAprobar() {
  const [rechazadas, setRechazadas] = useState(false);
  const [abrir, setAbrir] = useState<CompraWallet | null>(null);
  const { data, error } = usar<CompraWallet[]>(`/wallet?estado=${rechazadas ? 'rechazada' : 'pendiente'}`);
  const destinos = usarDestinos();
  const categorias = usar<Categoria[]>('/categorias');
  const cuentas = usar<Cuenta[]>('/cuentas');
  const accion = usarAccion();
  if (!data || !destinos.data) return <Carga error={error ?? destinos.error} />;
  const sugerencia = (w: CompraWallet) => {
    if (!w.categoria_id) return null;
    const d = destinoInicial(destinos.data, { fecha: w.fecha, tipo: w.tipo, categoria_id: w.categoria_id });
    const linea = destinos.data.find((x) => x.mes === d.presupuesto)?.partidas.find((p) => p.id === d.linea);
    return linea ? `${linea.nombre}, ${nombreMes(d.presupuesto as string)}` : categorias.data?.find((c) => c.id === w.categoria_id)?.nombre;
  };
  return (
    <>
      <div className="seccion-alto"><p className="suave">{rechazadas ? 'No cuentan en nada. Puede recuperarlas si fue un error.' : 'Estas compras no cuentan en nada hasta que usted las apruebe.'}</p>
        <button type="button" className="enlace" onClick={() => setRechazadas(!rechazadas)}>{rechazadas ? 'Ver las que faltan' : 'Ver rechazadas'}</button></div>
      <section className="panel tablero">
        {data.length === 0 && (rechazadas ? <Vacio titulo="No hay compras rechazadas" /> : <Vacio titulo="No hay compras por aprobar" accion={<Link className="boton" to="/iphone">Ver la conexión con el iPhone</Link>}>Lo que pague con Apple Wallet aparece aquí.</Vacio>)}
        <ul className="compras">{data.map((w) => {
          const sug = rechazadas ? null : sugerencia(w);
          return (
            <li key={w.id}><IconoCategoria c={categorias.data?.find((c) => c.id === w.categoria_id)} />
              <span className="crece"><b>{w.comercio}</b><small><Smartphone size={12} aria-hidden /> {[fechaLarga(w.fecha), w.hora, cuentas.data?.find((c) => c.id === w.cuenta_id)?.nombre].filter(Boolean).join(', ')}</small>{sug && <small>Sugerido: {sug}</small>}</span>
              <b><Dinero v={w.tipo === 'gasto' ? -w.monto : w.monto} m={w.moneda} signo tono={w.tipo === 'ingreso' ? 'positivo' : undefined} /></b>
              <span className="acciones">{rechazadas
                ? <button type="button" className="boton chico" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: `/wallet/${w.id}/recuperar`, listo: 'Vuelve a estar por aprobar' })}><Undo2 size={15} aria-hidden />Recuperar</button>
                : <><button type="button" className="boton chico" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: `/wallet/${w.id}/rechazar`, listo: 'Compra rechazada' })}><X size={15} aria-hidden />Rechazar</button><button type="button" className="boton primario chico" onClick={() => setAbrir(w)}><Check size={15} aria-hidden />Aprobar</button></>}</span></li>
          );
        })}</ul>
      </section>
      {abrir && <Aprobar w={abrir} destinos={destinos.data} cerrar={() => setAbrir(null)} />}
    </>
  );
}
