import { useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { MONEDAS, type Moneda } from '../../../shared/dinero.ts';
import { fechaCorta } from '../../../shared/fechas.ts';
import { usar, usarAccion } from '../api.ts';
import type { Perfil, Tasa } from '../tipos.ts';
import { Borrar } from '../ui/borrar.tsx';
import { Acciones, Carga, Encabezado, Formulario, Vacio, Ventana, type Campo } from '../ui/base.tsx';

const valor = (n: number) => n.toLocaleString('es-CR', { maximumFractionDigits: 4 });

/** Cada persona escoge sus monedas y a cuánto las compra y las vende. El dólar puede seguir a Hacienda. */
export default function Monedas() {
  const { data, error } = usar<Tasa[]>('/tasas');
  const hacienda = usar<Tasa[]>('/tasas/hacienda');
  const perfil = usar<Perfil>('/perfil').data;
  const accion = usarAccion();
  const [editar, setEditar] = useState<Tasa | 'nueva' | null>(null);
  const [quitar, setQuitar] = useState<Tasa | null>(null);
  if (!data) return <Carga error={error} />;
  const oficial = hacienda.data?.[0];
  const propio = (v: { nueva?: unknown; automatica?: unknown }) => Boolean(v.nueva) && v.nueva !== 'CRC' && !(v.automatica && v.nueva === 'USD');
  const libres = (Object.keys(MONEDAS) as Moneda[]).filter((m) => (m === 'CRC' ? perfil && !perfil.colones : true) && !data.some((t) => t.moneda === m));
  const cerrar = () => setEditar(null);
  const campos: Campo[] = [
    { n: 'nueva', e: 'Moneda', t: 'lista', op: [['', 'Escoja una moneda'], ...libres.map((m): [string, string] => [m, `${MONEDAS[m][0]} (${m})`])], si: () => editar === 'nueva' },
    { n: 'automatica', e: 'Usar el tipo de cambio de Hacienda', t: 'si', ayuda: 'Se actualiza solo cada día.', si: (v) => v.nueva === 'USD' },
    { n: 'compra', e: 'Compra (₡)', t: 'numero', paso: 0.0001, media: true, ayuda: 'Lo que le dan por una.', si: propio },
    { n: 'venta', e: 'Venta (₡)', t: 'numero', paso: 0.0001, media: true, ayuda: 'Lo que le cuesta una.', si: propio },
  ];
  return (
    <>
      <Encabezado titulo="Monedas" bajada="Las monedas que usa, con su compra y su venta. Los totales siempre se ven en colones.">
        <button type="button" className="boton" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: '/tasas/hacienda', listo: 'Consulta a Hacienda hecha' })}><RefreshCw size={16} aria-hidden />Actualizar el dólar</button>
        <button type="button" className="boton primario" onClick={() => setEditar('nueva')}><Plus size={17} aria-hidden />Agregar moneda</button>
      </Encabezado>
      {data.length === 0 && perfil?.moneda === 'CRC' && <section className="panel"><Vacio titulo="Solo usa colones" accion={<button type="button" className="boton primario" onClick={() => setEditar('nueva')}>Agregar moneda</button>}>Agregue el dólar, el euro u otra si gana, gasta o guarda en ella.</Vacio></section>}
      <div className="rejilla">{perfil?.colones && perfil.moneda !== 'CRC' && <section className="panel"><h2>{MONEDAS.CRC[0]}</h2><p className="suave">Se le ofrece al anotar un movimiento. No necesita tipo de cambio.</p>
        <div className="acciones"><button type="button" className="boton chico" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: '/perfil/colones', metodo: 'PUT', cuerpo: { usar: false }, listo: 'Ya no se le ofrecen los colones' })}>Quitar</button></div></section>}{data.map((t) => (
        <section key={t.moneda} className="panel"><div className="panel-alto"><h2>{MONEDAS[t.moneda][0]}</h2><span className="estado" data-estado={t.automatica ? 'hecho' : undefined}>{t.automatica ? 'Hacienda' : 'Propio'}</span></div>
          <dl className="compra-venta">{(['compra', 'venta'] as const).map((k) => <div key={k}><dt>{k === 'compra' ? 'Compra' : 'Venta'}</dt><dd>{t[k] ? `₡${valor(t[k])}` : 'Sin dato'}</dd></div>)}</dl>
          <small>Por 1 {t.moneda}{t.fecha && `, del ${fechaCorta(t.fecha)}`}{!t.automatica && t.moneda === 'USD' && oficial && `. En Hacienda: ₡${valor(oficial.compra)} y ₡${valor(oficial.venta)}`}</small>
          <div className="acciones">{!t.automatica && t.moneda === 'USD' && <button type="button" className="boton chico" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: `/tasas/${t.moneda}`, metodo: 'PUT', cuerpo: { automatica: true }, listo: 'Ahora usa el de Hacienda' })}>Usar el de Hacienda</button>}<Acciones nombre={MONEDAS[t.moneda][0]} verbo="Quitar" editar={() => setEditar(t)} borrar={() => setQuitar(t)} /></div>
        </section>))}</div>
      <p className="suave">La compra se usa para lo que recibe, tiene guardado o le deben; la venta, para lo que gasta o debe. Un cambio de valor aplica a lo que anote desde ahora. Lo ya registrado conserva el tipo de cambio de su día.</p>
      {editar && <Ventana titulo={editar === 'nueva' ? 'Agregar moneda' : MONEDAS[editar.moneda][0]} cerrar={cerrar}><Formulario boton="Guardar" cerrar={cerrar} ocupado={accion.isPending} campos={campos}
        inicial={editar === 'nueva' ? { nueva: null, automatica: true, compra: '', venta: '' } : { nueva: editar.moneda, automatica: Boolean(editar.automatica), compra: editar.compra || '', venta: editar.venta || '' }}
        guardar={(v) => { if (v.nueva === 'CRC') return accion.mutate({ ruta: '/perfil/colones', metodo: 'PUT', cuerpo: { usar: true }, listo: 'Moneda guardada' }, { onSuccess: cerrar }); const automatica = !propio(v); accion.mutate({ ruta: `/tasas/${v.nueva as string}`, metodo: 'PUT', cuerpo: { automatica, ...(automatica ? {} : { compra: Number(v.compra), venta: Number(v.venta) }) }, listo: 'Moneda guardada' }, { onSuccess: cerrar }); }} /></Ventana>}
      {quitar && <Borrar que="moneda" boton="Quitar" ruta={`/tasas/${quitar.moneda}`} listo="Moneda quitada" cerrar={() => setQuitar(null)}>{MONEDAS[quitar.moneda][0]} dejará de aparecer al anotar. Lo que ya registró no cambia.</Borrar>}
    </>
  );
}
