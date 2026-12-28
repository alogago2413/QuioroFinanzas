import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ChevronLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import { fechaLarga, hoy, nombreMes, sumarMeses } from '../../../shared/fechas.ts';
import { usar, usarAccion } from '../api.ts';
import type { Deuda, Tasa } from '../tipos.ts';
import { Barra, Carga, Confirmar, Dinero, Encabezado, Formulario, Vacio, Ventana, opcionesMoneda } from '../ui/base.tsx';

/** Meses que faltan pagando la cuota actual; null si la cuota no alcanza a cubrir el interés. */
function mesesRestantes(d: Deuda): number | null {
  if (d.saldo <= 0) return 0;
  const i = d.tasa / 1200;
  if (d.cuota <= d.saldo * i || d.cuota <= 0) return null;
  return Math.ceil(i ? -Math.log(1 - d.saldo * i / d.cuota) / Math.log(1 + i) : d.saldo / d.cuota);
}
export default function Deudas() {
  const tasas = usar<Tasa[]>('/tasas');
  const { data, error } = usar<Deuda[]>('/deudas');
  const accion = usarAccion();
  const [editar, setEditar] = useState<Deuda | 'nueva' | null>(null);
  const [pagar, setPagar] = useState<Deuda | null>(null);
  const { id } = useParams();
  const navegar = useNavigate();
  const [borrar, setBorrar] = useState<Deuda | null>(null);
  if (!data) return <Carga error={error} />;
  const ver = data.find((d) => String(d.id) === id);
  const faltan = ver ? mesesRestantes(ver) : null;
  const activas = data.filter((d) => d.activo && d.moneda === 'CRC');
  return (
    <>
      {ver ? <>
        <Link to="/deudas" className="volver"><ChevronLeft size={16} aria-hidden />Deudas</Link>
        <Encabezado titulo={ver.nombre} bajada={ver.acreedor || undefined}><button type="button" className="boton" onClick={() => setEditar(ver)}><Pencil size={15} aria-hidden />Editar</button>{ver.saldo > 0 && <button type="button" className="boton primario" onClick={() => setPagar(ver)}>Registrar pago</button>}</Encabezado>
        <div className="kpis">
          <div data-tono="heroe"><span className="rot">Debe</span><span className="valor"><Dinero v={ver.saldo} m={ver.moneda} /></span><small>de <Dinero v={ver.monto_inicial} m={ver.moneda} /> originales</small></div>
          <div data-tono="entra"><span className="rot">Ya pagó</span><span className="valor">{Math.max(0, Math.round((1 - ver.saldo / ver.monto_inicial) * 100))} %</span><Barra valor={ver.monto_inicial - ver.saldo} total={ver.monto_inicial} tono="positivo" /></div>
          <div data-tono="sale"><span className="rot">Cuota</span><span className="valor"><Dinero v={ver.cuota} m={ver.moneda} /></span><small>El día {ver.dia}, al {ver.tasa.toLocaleString('es-CR')} % anual</small></div>
          <div data-tono="info"><span className="rot">Termina</span><span className="valor">{ver.saldo === 0 ? 'Cancelada' : faltan == null ? 'Sin fecha' : nombreMes(sumarMeses(hoy().slice(0, 7), faltan))}</span><small>{ver.saldo > 0 && (faltan == null ? 'La cuota no cubre el interés' : `Faltan unas ${faltan} cuotas`)}</small></div>
        </div>
        <section className="panel"><div className="panel-alto"><h2>Pagos</h2>{ver.pagos.length > 0 && <span className="suave">A intereses: <Dinero v={ver.pagos.reduce((t, p) => t + p.interes, 0)} m={ver.moneda} /></span>}</div>{ver.pagos.length === 0 ? <p className="suave">Todavía no hay pagos.</p> : <ul className="lista">{ver.pagos.map((p) => <li key={p.id}><span className="crece"><b>{fechaLarga(p.fecha)}</b><small>Capital <Dinero v={p.capital} m={ver.moneda} />, interés <Dinero v={p.interes} m={ver.moneda} /></small></span><Dinero v={p.monto} m={ver.moneda} />{!p.movimiento_id && <button type="button" className="icono" disabled={accion.isPending} aria-label="Borrar pago" onClick={() => accion.mutate({ ruta: `/deudas/pagos/${p.id}`, metodo: 'DELETE', listo: 'Pago borrado' })}><Trash2 size={16} /></button>}</li>)}</ul>}</section>
        {ver.nota && <section className="panel"><h2>Nota</h2><p>{ver.nota}</p></section>}
      </> : <>
      <Encabezado titulo="Deudas" bajada={activas.length ? <>Debe <b><Dinero v={activas.reduce((t, d) => t + d.saldo, 0)} /></b> y paga <b><Dinero v={activas.reduce((t, d) => t + d.cuota, 0)} /></b> por mes.</> : undefined}><button type="button" className="boton primario" onClick={() => setEditar('nueva')}><Plus size={18} aria-hidden />Nueva deuda</button></Encabezado>
      {data.length === 0 && <section className="panel"><Vacio titulo="No tiene deudas registradas">Agregue un préstamo para ver cuándo termina y cuánto va a intereses.</Vacio></section>}
      <div className="rejilla">{data.map((d) => {
        const n = mesesRestantes(d);
        return (
          <article key={d.id} className="panel" data-inactivo={!d.activo || undefined}>
            <div className="panel-alto"><h2><Link to={`/deudas/${d.id}`}>{d.nombre}</Link></h2><button type="button" className="icono" onClick={() => setEditar(d)} aria-label={`Editar ${d.nombre}`}><Pencil size={16} /></button></div>
            <p className="cifra media"><Dinero v={d.saldo} m={d.moneda} /></p>
            <div className="medida"><div><span>{Math.max(0, Math.round((1 - d.saldo / d.monto_inicial) * 100))} % pagado</span><span>de <Dinero v={d.monto_inicial} m={d.moneda} /></span></div><Barra valor={d.monto_inicial - d.saldo} total={d.monto_inicial} tono="positivo" /></div>
            <p className="suave">{d.saldo === 0 ? 'Cancelada' : <>Cuota de <Dinero v={d.cuota} m={d.moneda} /> el día {d.dia}, al {d.tasa.toLocaleString('es-CR')} % anual. {n == null ? 'La cuota no alcanza a cubrir el interés.' : `Termina cerca de ${nombreMes(sumarMeses(hoy().slice(0, 7), n))}.`}</>}</p>
            <div className="acciones">{d.saldo > 0 && <button type="button" className="boton primario chico" onClick={() => setPagar(d)}>Registrar pago</button>}<Link className="boton chico" to={`/deudas/${d.id}`}>Ver detalle</Link></div>
          </article>
        );
      })}</div></>}
      {editar && (
        <Ventana titulo={editar === 'nueva' ? 'Nueva deuda' : 'Editar deuda'} cerrar={() => setEditar(null)}>
          <Formulario boton="Guardar" cerrar={() => setEditar(null)} ocupado={accion.isPending} borrar={editar === 'nueva' ? undefined : () => { setBorrar(editar); setEditar(null); }}
            inicial={editar === 'nueva' ? { nombre: '', acreedor: '', moneda: 'CRC', monto_inicial: 0, saldo: 0, tasa: 0, cuota: 0, dia: 1, inicio: hoy(), en_presupuesto: true, activo: true, nota: '' } : { ...editar, en_presupuesto: Boolean(editar.en_presupuesto), activo: Boolean(editar.activo) }}
            alCambiar={(v, n) => (n === 'monto_inicial' && editar === 'nueva' ? { ...v, saldo: v.monto_inicial } : v)}
            campos={[
              { n: 'nombre', e: 'Nombre', t: 'texto' }, { n: 'acreedor', e: 'A quién le debe', t: 'texto', opcional: true, media: true, max: 80 }, { n: 'moneda', e: 'Moneda', t: 'lista', media: true, op: opcionesMoneda(tasas.data) },
              { n: 'monto_inicial', e: 'Monto original', t: 'monto', media: true }, { n: 'saldo', e: 'Saldo de hoy', t: 'monto', media: true, opcional: true }, { n: 'cuota', e: 'Cuota mensual', t: 'monto', media: true, opcional: true }, { n: 'tasa', e: 'Interés anual (%)', t: 'numero', media: true, max: 200 },
              { n: 'dia', e: 'Día de pago', t: 'dia', media: true }, { n: 'inicio', e: 'Fecha de inicio', t: 'fecha', media: true },
              { n: 'en_presupuesto', e: 'Agregar la cuota al presupuesto de cada mes', t: 'si', ayuda: 'Apáguelo si ya se la rebajan del salario o la tiene como gasto fijo.', si: (v) => v.moneda === 'CRC' }, { n: 'activo', e: 'Activa', t: 'si' }, { n: 'nota', e: 'Nota', t: 'nota', opcional: true },
            ]}
            guardar={(v) => { const cuerpo = Object.fromEntries(['nombre', 'acreedor', 'moneda', 'monto_inicial', 'saldo', 'tasa', 'cuota', 'dia', 'inicio', 'en_presupuesto', 'activo', 'nota'].map((k) => [k, v[k]])); accion.mutate({ ruta: editar === 'nueva' ? '/deudas' : `/deudas/${editar.id}`, metodo: editar === 'nueva' ? 'POST' : 'PUT', cuerpo, listo: 'Deuda guardada' }, { onSuccess: () => setEditar(null) }); }} />
        </Ventana>
      )}
      {pagar && (
        <Ventana titulo={`Pago a ${pagar.nombre}`} cerrar={() => setPagar(null)}>
          <Formulario boton="Registrar pago" cerrar={() => setPagar(null)} ocupado={accion.isPending} inicial={{ monto: pagar.cuota, fecha: hoy(), interes: Math.round(pagar.saldo * pagar.tasa / 1200), nota: '', moneda: pagar.moneda }}
            campos={[{ n: 'monto', e: 'Monto pagado', t: 'monto', grande: true }, { n: 'interes', e: 'De eso, a intereses', t: 'monto', opcional: true, media: true, ayuda: 'Estimado con el saldo de hoy. Corríjalo con su recibo.' }, { n: 'fecha', e: 'Fecha', t: 'fecha', media: true }, { n: 'nota', e: 'Nota', t: 'nota', opcional: true }]}
            extra={() => pagar.en_presupuesto ? <p className="nota-aviso">Este pago solo baja el saldo. Para que cuente en el mes, páguelo desde el presupuesto.</p> : null}
            guardar={(v) => accion.mutate({ ruta: `/deudas/${pagar.id}/pagos`, cuerpo: { monto: v.monto, interes: v.interes, fecha: v.fecha, nota: v.nota }, listo: 'Pago registrado' }, { onSuccess: () => setPagar(null) })} />
        </Ventana>
      )}
      {borrar && <Confirmar titulo="Borrar deuda" boton="Borrar" cerrar={() => setBorrar(null)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/deudas/${borrar.id}`, metodo: 'DELETE', listo: 'Deuda borrada' }, { onSettled: () => setBorrar(null), onSuccess: () => navegar('/deudas') })}><p>Se borrará “{borrar.nombre}” con sus pagos. No se puede deshacer.</p></Confirmar>}
    </>
  );
}
