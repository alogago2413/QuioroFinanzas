import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ChevronLeft, ChevronRight, Landmark, Pencil, Plus, Trash2 } from 'lucide-react';
import { fechaCorta, fechaEnMes, fechaLarga, hoy, mesDe, nombreMes, sumarMeses } from '../../../shared/fechas.ts';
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
const pagado = (d: Deuda) => (d.monto_inicial > 0 ? Math.min(100, Math.max(0, Math.round((1 - d.saldo / d.monto_inicial) * 100))) : 0);
const interesDelMes = (d: Deuda) => Math.round(d.saldo * d.tasa / 1200);
/** Lo que falta de intereses si sigue pagando la cuota actual. */
function interesRestante(d: Deuda): number {
  let [saldo, total] = [d.saldo, 0];
  for (let n = mesesRestantes(d) ?? 0; n > 0 && saldo > 0; n--) { const i = Math.round(saldo * d.tasa / 1200); total += i; saldo -= d.cuota - i; }
  return total;
}
/** Próximo día de pago; si ya anotó un pago este mes, el del mes siguiente. */
function proximoPago(d: Deuda): string {
  const mes = mesDe(hoy());
  const este = fechaEnMes(mes, d.dia);
  return este < hoy() || d.pagos.some((p) => mesDe(p.fecha) === mes) ? fechaEnMes(sumarMeses(mes, 1), d.dia) : este;
}
const termina = (d: Deuda) => { const n = mesesRestantes(d); return d.saldo <= 0 ? 'Cancelada' : n == null ? 'Sin fecha' : nombreMes(sumarMeses(mesDe(hoy()), n)); };

function Avance({ d }: { d: Deuda }) {
  return <div className="deuda-avance"><div><span><b>{pagado(d)} %</b> pagado</span><span><Dinero v={Math.max(0, d.monto_inicial - d.saldo)} m={d.moneda} /> de <Dinero v={d.monto_inicial} m={d.moneda} /></span></div><Barra valor={d.monto_inicial - d.saldo} total={d.monto_inicial} tono="positivo" /></div>;
}
function Datos({ d }: { d: Deuda }) {
  return (
    <dl className="deuda-datos">
      <div><dt>Cuota</dt><dd>{d.cuota ? <Dinero v={d.cuota} m={d.moneda} /> : 'Sin cuota'}</dd></div>
      <div><dt>Próximo pago</dt><dd>{d.saldo > 0 ? fechaCorta(proximoPago(d)) : 'Ninguno'}</dd></div>
      <div><dt>Interés anual</dt><dd>{d.tasa ? `${d.tasa.toLocaleString('es-CR')} %` : 'Sin interés'}</dd></div>
      <div><dt>Termina</dt><dd className="mayuscula">{termina(d)}</dd></div>
    </dl>
  );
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
  const interes = ver ? Math.min(interesDelMes(ver), ver.cuota) : 0;
  const activas = data.filter((d) => d.activo && d.saldo > 0);
  const enCrc = (v: number, m: Deuda['moneda']) => (m === 'CRC' ? v : Math.round(v * (tasas.data?.find((t) => t.moneda === m)?.venta ?? 0)));
  const suma = (f: (d: Deuda) => number) => activas.reduce((t, d) => t + enCrc(f(d), d.moneda), 0);
  const siguiente = activas.filter((d) => d.cuota > 0).sort((a, b) => proximoPago(a).localeCompare(proximoPago(b)))[0];
  return (
    <>
      {ver ? <>
        <Link to="/deudas" className="volver"><ChevronLeft size={16} aria-hidden />Deudas</Link>
        <Encabezado titulo={ver.nombre} bajada={ver.acreedor || undefined}><button type="button" className="boton" onClick={() => setEditar(ver)}><Pencil size={15} aria-hidden />Editar</button>{ver.saldo > 0 && <button type="button" className="boton primario" onClick={() => setPagar(ver)}>Registrar pago</button>}</Encabezado>
        <section className="deuda-alto">
          <div><small>Debe</small><b className="cifra"><Dinero v={ver.saldo} m={ver.moneda} /></b></div>
          <Avance d={ver} /><Datos d={ver} />
        </section>
        {ver.saldo > 0 && ver.cuota > 0 && <section className="panel"><h2>Su cuota</h2>
          {faltan == null ? <p className="nota-aviso">La cuota no alcanza a cubrir el interés: si sigue así, la deuda no baja.</p> : <>
            <div className="reparto" aria-hidden><span style={{ flexGrow: ver.cuota - interes }} /><span style={{ flexGrow: interes }} /></div>
            <div className="reparto-datos"><span><small>Baja la deuda</small><b><Dinero v={ver.cuota - interes} m={ver.moneda} /></b></span><span><small>Se va en intereses</small><b><Dinero v={interes} m={ver.moneda} /></b></span></div>
            <p className="suave">{faltan === 1 ? 'Le falta 1 cuota' : `Le faltan unas ${faltan} cuotas`}{ver.tasa > 0 && <> y pagará cerca de <Dinero v={interesRestante(ver)} m={ver.moneda} /> más en intereses</>}.</p></>}
        </section>}
        <section className="panel"><div className="panel-alto"><h2>Pagos</h2>{ver.pagos.length > 0 && <span className="suave">A intereses: <Dinero v={ver.pagos.reduce((t, p) => t + p.interes, 0)} m={ver.moneda} /></span>}</div>{ver.pagos.length === 0 ? <p className="suave">Todavía no hay pagos.</p> : <ul className="lista">{ver.pagos.map((p) => <li key={p.id}><span className="crece"><b>{fechaLarga(p.fecha)}</b><small>Capital <Dinero v={p.capital} m={ver.moneda} />, interés <Dinero v={p.interes} m={ver.moneda} /></small></span><Dinero v={p.monto} m={ver.moneda} />{!p.movimiento_id && <button type="button" className="icono" disabled={accion.isPending} aria-label="Borrar pago" onClick={() => accion.mutate({ ruta: `/deudas/pagos/${p.id}`, metodo: 'DELETE', listo: 'Pago borrado' })}><Trash2 size={16} /></button>}</li>)}</ul>}</section>
        {ver.nota && <section className="panel"><h2>Nota</h2><p>{ver.nota}</p></section>}
      </> : <>
      <Encabezado titulo="Deudas" bajada="Lo que debe, cuánto paga y cuándo termina."><button type="button" className="boton primario" onClick={() => setEditar('nueva')}><Plus size={18} aria-hidden />Nueva deuda</button></Encabezado>
      {activas.length > 0 && <section className="deuda-alto resumen">
        <div><small>Debe en total</small><b className="cifra"><Dinero v={suma((d) => d.saldo)} /></b></div>
        <dl className="deuda-datos">
          <div><dt>Paga por mes</dt><dd><Dinero v={suma((d) => d.cuota)} /></dd></div>
          <div><dt>De eso, intereses</dt><dd><Dinero v={suma((d) => Math.min(interesDelMes(d), d.cuota))} /></dd></div>
          <div><dt>Próximo pago</dt><dd>{siguiente ? `${fechaCorta(proximoPago(siguiente))}, ${siguiente.nombre}` : 'Sin cuotas'}</dd></div>
        </dl>
      </section>}
      {data.length === 0 && <section className="panel"><Vacio titulo="No tiene deudas registradas">Agregue un préstamo para ver cuándo termina y cuánto va a intereses.</Vacio></section>}
      {data.map((d) => (
        <article key={d.id} className="panel deuda" data-inactivo={!d.activo || undefined}>
          <div className="deuda-que">
            <span className="ficha" data-color={d.saldo > 0 ? 5 : 3} aria-hidden><Landmark size={17} /></span>
            <Link className="crece sin-estilo" to={`/deudas/${d.id}`}><b>{d.nombre}</b>{d.acreedor && <small>{d.acreedor}</small>}</Link>
            <span className="derecha"><small>{d.saldo > 0 ? 'Debe' : 'Cancelada'}</small><b className="cifra media"><Dinero v={d.saldo} m={d.moneda} /></b></span>
          </div>
          <Avance d={d} /><Datos d={d} />
          {d.saldo > 0 && mesesRestantes(d) == null && d.cuota > 0 && <p className="nota-aviso">La cuota no alcanza a cubrir el interés.</p>}
          <div className="acciones">{d.saldo > 0 && <button type="button" className="boton primario chico" onClick={() => setPagar(d)}>Registrar pago</button>}<button type="button" className="boton chico" onClick={() => setEditar(d)}><Pencil size={14} aria-hidden />Editar</button><Link className="boton chico" to={`/deudas/${d.id}`}>Ver detalle<ChevronRight size={15} aria-hidden /></Link></div>
        </article>))}</>}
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
