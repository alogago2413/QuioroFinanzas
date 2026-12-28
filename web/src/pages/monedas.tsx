import { useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { MONEDAS, type Moneda } from '../../../shared/dinero.ts';
import { fechaCorta } from '../../../shared/fechas.ts';
import { usar, usarAccion } from '../api.ts';
import type { Tasa } from '../tipos.ts';
import { Carga, Encabezado, Formulario, Vacio, Ventana, type Campo } from '../ui/base.tsx';

const DE_HACIENDA = ['USD', 'EUR'];
const valor = (n: number) => n.toLocaleString('es-CR', { maximumFractionDigits: 4 });

/** Cada persona escoge sus monedas y a cuánto las cambia: con el dato de Hacienda o con el suyo. */
export default function Monedas() {
  const { data, error } = usar<Tasa[]>('/tasas');
  const hacienda = usar<Tasa[]>('/tasas/hacienda');
  const accion = usarAccion();
  const [editar, setEditar] = useState<Tasa | 'nueva' | null>(null);
  if (!data) return <Carga error={error} />;
  const oficial = (m: unknown) => hacienda.data?.find((t) => t.moneda === m);
  const libres = (Object.keys(MONEDAS) as Moneda[]).filter((m) => m !== 'CRC' && !data.some((t) => t.moneda === m));
  const cerrar = () => setEditar(null);
  const campos: Campo[] = [
    { n: 'nueva', e: 'Moneda', t: 'lista', op: [['', 'Escoja una moneda'], ...libres.map((m): [string, string] => [m, `${MONEDAS[m][0]} (${m})`])], si: () => editar === 'nueva' },
    { n: 'automatica', e: 'Usar el tipo de cambio de Hacienda', t: 'si', ayuda: 'Se actualiza solo cada día.', si: (v) => DE_HACIENDA.includes(v.nueva as string) },
    { n: 'colones', e: 'Cuántos colones vale', t: 'numero', paso: 0.0001, si: (v) => Boolean(v.nueva) && !(v.automatica && DE_HACIENDA.includes(v.nueva as string)) },
  ];
  return (
    <>
      <Encabezado titulo="Monedas" bajada="Escoja las monedas que usa y a cuánto las cambia. Los totales siempre se ven en colones.">
        <button type="button" className="boton" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: '/tasas/hacienda', listo: 'Consulta a Hacienda hecha' })}><RefreshCw size={16} aria-hidden />Consultar Hacienda</button>
        <button type="button" className="boton primario" onClick={() => setEditar('nueva')}><Plus size={17} aria-hidden />Agregar moneda</button>
      </Encabezado>
      {data.length === 0 && <section className="panel"><Vacio titulo="Solo usa colones" accion={<button type="button" className="boton primario" onClick={() => setEditar('nueva')}>Agregar moneda</button>}>Agregue el dólar, el euro u otra si gana, gasta o guarda en ella.</Vacio></section>}
      <div className="rejilla">{data.map((t) => (
        <section key={t.moneda} className="panel"><div className="panel-alto"><h2>{MONEDAS[t.moneda][0]}</h2><span className="estado" data-estado={t.automatica ? 'hecho' : undefined}>{t.automatica ? 'Hacienda' : 'Propio'}</span></div>
          <p className="cifra">{t.colones ? `₡${valor(t.colones)}` : 'Sin dato'}</p>
          <small>Por 1 {t.moneda}{t.fecha && `, del ${fechaCorta(t.fecha)}`}{!t.automatica && oficial(t.moneda) && `. En Hacienda está a ₡${valor(oficial(t.moneda)!.colones)}`}</small>
          <div className="acciones"><button type="button" className="boton chico" onClick={() => setEditar(t)}>Cambiar</button>
            {!t.automatica && DE_HACIENDA.includes(t.moneda) && <button type="button" className="boton chico" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: `/tasas/${t.moneda}`, metodo: 'PUT', cuerpo: { automatica: true }, listo: 'Ahora usa el de Hacienda' })}>Usar el de Hacienda</button>}</div>
        </section>))}</div>
      <p className="suave">Un cambio de valor aplica a lo que anote desde ahora. Lo ya registrado conserva el tipo de cambio de su día.</p>
      {editar && <Ventana titulo={editar === 'nueva' ? 'Agregar moneda' : MONEDAS[editar.moneda][0]} cerrar={cerrar}><Formulario boton="Guardar" cerrar={cerrar} ocupado={accion.isPending} campos={campos}
        inicial={editar === 'nueva' ? { nueva: null, automatica: true, colones: '' } : { nueva: editar.moneda, automatica: Boolean(editar.automatica), colones: editar.colones || '' }}
        borrar={editar === 'nueva' ? undefined : () => accion.mutate({ ruta: `/tasas/${editar.moneda}`, metodo: 'DELETE', listo: 'Moneda quitada' }, { onSuccess: cerrar })}
        guardar={(v) => { const automatica = Boolean(v.automatica) && DE_HACIENDA.includes(v.nueva as string); accion.mutate({ ruta: `/tasas/${v.nueva as string}`, metodo: 'PUT', cuerpo: { automatica, ...(automatica ? {} : { colones: Number(v.colones) }) }, listo: 'Moneda guardada' }, { onSuccess: cerrar }); }} /></Ventana>}
    </>
  );
}
