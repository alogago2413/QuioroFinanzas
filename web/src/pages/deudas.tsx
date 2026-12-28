import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ChevronLeft, ChevronRight, Landmark, Pencil, Plus, Trash2 } from 'lucide-react';
import { fechaCorta, fechaEnMes, fechaLarga, hoy, mesDe, nombreMes, sumarMeses } from '../../../shared/fechas.ts';
import { interesDeCuota, proyectar } from '../../../shared/deudas.ts';
import { usar, usarAccion } from '../api.ts';
import type { Empresa } from './empresas.tsx';
import { usarMoneda } from '../cobro.ts';
import { PagarMasRapido } from './deudas-plan.tsx';
import type { Deuda, Tasa } from '../tipos.ts';
import { Borrar } from '../ui/borrar.tsx';
import { Acciones, Barra, Carga, Dinero, Encabezado, Formulario, Vacio, Ventana, opcionesMoneda, Pestanas } from '../ui/base.tsx';

/** Meses que faltan pagando la cuota actual; null si la cuota no alcanza a cubrir el interés. */
const mesesRestantes = (d: Deuda): number | null => proyectar(d)?.meses ?? null;
const pagado = (d: Deuda) => (d.monto_inicial > 0 ? Math.min(100, Math.max(0, Math.round((1 - d.saldo / d.monto_inicial) * 100))) : 0);
const interesDelMes = (d: Deuda) => Math.round(d.saldo * d.tasa / 1200);
/** Lo que falta de intereses si sigue pagando la cuota actual. */
const interesRestante = (d: Deuda): number => { const p = proyectar(d); return p ? p.costo - p.meses * d.cargo : 0; };
/** Próximo día de pago; si ya anotó un pago este mes, el del mes siguiente. */
function proximoPago(d: Deuda): string {
  const mes = mesDe(hoy());
  const este = fechaEnMes(mes, d.dia);
  return este < hoy() || d.pagos.some((p) => !p.extra && mesDe(p.fecha) === mes) ? fechaEnMes(sumarMeses(mes, 1), d.dia) : este;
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
      <div><dt>Interés anual</dt><dd>{!d.tasa_sabida ? 'No la sabe' : d.tasa ? `${d.tasa.toLocaleString('es-CR')} %` : 'Sin interés'}</dd></div>
      <div><dt>{d.tasa_sabida ? 'Termina' : 'Termina, aproximado'}</dt><dd className="mayuscula">{termina(d)}</dd></div>
    </dl>
  );
}

type Forma = 'presupuesto' | 'planilla' | 'aparte';
const formaDe = (d: Deuda): Forma => (d.en_planilla ? 'planilla' : d.en_presupuesto && d.moneda === 'CRC' ? 'presupuesto' : 'aparte');
const FORMAS: [Forma, string][] = [['aparte', 'Por aparte'], ['presupuesto', 'En el presupuesto'], ['planilla', 'Rebajada del salario']];
const Chip = ({ d }: { d: Deuda }) => <span className="estado" data-estado={formaDe(d) === 'aparte' ? undefined : 'hecho'}>{FORMAS.find(([k]) => k === formaDe(d))![1]}</span>;
/** El lugar o la persona a quien le debe. "Junta" y "junta " son el mismo; sin indicarlo, la deuda va sola. */
const claveDe = (d: Deuda) => d.acreedor.trim().toLocaleLowerCase('es').normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ');
const rutaLugar = (d: Deuda) => (claveDe(d) ? `/deudas/lugar/${encodeURIComponent(claveDe(d))}` : `/deudas/${d.id}`);

export default function Deudas() {
  const tasas = usar<Tasa[]>('/tasas');
  const { data, error } = usar<Deuda[]>('/deudas');
  const accion = usarAccion();
  const principal = usarMoneda();
  const [editar, setEditar] = useState<Deuda | 'nueva' | null>(null);
  const [pagar, setPagar] = useState<Deuda | null>(null);
  const [quitar, setQuitar] = useState<Deuda['pagos'][number] | null>(null);
  const { id, lugar } = useParams();
  const [saldo, setSaldo] = useState<Deuda | null>(null);
  const navegar = useNavigate();
  const [borrar, setBorrar] = useState<Deuda | null>(null);
  const empresas = (usar<Empresa[]>('/empresas').data ?? []).filter((e) => e.activo);
  if (!data) return <Carga error={error} />;
  const ver = data.find((d) => String(d.id) === id);
  const faltan = ver ? mesesRestantes(ver) : null;
  const interes = ver ? Math.min(interesDelMes(ver), ver.cuota - ver.cargo) : 0;
  const baja = ver ? ver.cuota - ver.cargo - interes : 0;
  const activas = data.filter((d) => d.activo && d.saldo > 0);
  const enCrc = (v: number, m: Deuda['moneda']) => (m === 'CRC' ? v : Math.round(v * (tasas.data?.find((t) => t.moneda === m)?.venta ?? 0)));
  const suma = (f: (d: Deuda) => number, lista = activas) => lista.reduce((t, d) => t + enCrc(f(d), d.moneda), 0);
  const proxima = (lista: Deuda[]) => lista.filter((d) => d.saldo > 0 && d.cuota > 0).sort((a, b) => proximoPago(a).localeCompare(proximoPago(b)))[0];
  const siguiente = proxima(activas);
  const grupos = [...Map.groupBy(data, (d) => claveDe(d) || `#${d.id}`).values()].map((l) => ({ l, vivas: l.filter((d) => d.activo && d.saldo > 0) })).sort((a, b) => suma((d) => d.saldo, b.vivas) - suma((d) => d.saldo, a.vivas));
  const deLugar = lugar ? data.filter((d) => claveDe(d) === lugar) : [];
  const vivasLugar = deLugar.filter((d) => d.activo && d.saldo > 0);
  const lugares = [...new Map(data.filter((d) => d.acreedor).map((d) => [claveDe(d), d.acreedor.trim()])).values()].sort((a, b) => a.localeCompare(b, 'es'));
  const cambiarForma = (d: Deuda, forma: Forma) => forma !== formaDe(d) && accion.mutate({ ruta: `/deudas/${d.id}`, metodo: 'PATCH', cuerpo: { forma }, listo: { aparte: 'La lleva por aparte', presupuesto: 'Entrará en los presupuestos que cree', planilla: 'Saldrá como deducción en sus salarios' }[forma] });
  return (
    <>
      {ver ? <>
        <Link to={ver.acreedor ? rutaLugar(ver) : '/deudas'} className="volver"><ChevronLeft size={16} aria-hidden />{ver.acreedor || 'Deudas'}</Link>
        <Encabezado titulo={ver.nombre} bajada={ver.acreedor || undefined}><button type="button" className="boton" onClick={() => setSaldo(ver)}>Corregir saldo</button><button type="button" className="boton" onClick={() => setEditar(ver)}><Pencil size={15} aria-hidden />Editar</button><button type="button" className="boton texto-peligro" onClick={() => setBorrar(ver)}><Trash2 size={15} aria-hidden />Borrar</button>{ver.saldo > 0 && <button type="button" className="boton primario" onClick={() => setPagar(ver)}>Registrar pago</button>}</Encabezado>
        <section className="deuda-alto">
          <div><small>Debe</small><b className="cifra"><Dinero v={ver.saldo} m={ver.moneda} /></b></div>
          <Avance d={ver} /><Datos d={ver} />
        </section>
        {ver.saldo > 0 && <section className="panel"><h2>Cómo la paga</h2>
          {ver.moneda !== 'CRC' ? <p className="suave">Los presupuestos y la planilla se llevan en colones, así que esta deuda se lleva por aparte. Puede agregarla como gasto fijo.</p>
            : <><Pestanas etiqueta="Cómo la paga" valor={formaDe(ver)} cambiar={(f) => cambiarForma(ver, f)} opciones={FORMAS} />
              <p className="suave">{!ver.cuota && formaDe(ver) !== 'aparte' ? 'Falta poner la cuota mensual.' : { aparte: 'Usted anota aquí cada pago. La cuota no entra en ningún presupuesto.', presupuesto: <>La cuota de <Dinero v={ver.cuota} /> entra en cada presupuesto que cree.</>, planilla: <>Los <Dinero v={ver.cuota} /> salen como deducción en cada <Link to="/salarios">salario</Link> que registre, y con él se anota el pago solo.{empresas.length > 1 && (ver.empresa_id ? ` La rebaja ${empresas.find((e) => e.id === ver.empresa_id)?.nombre ?? 'una empresa anterior'}.` : ' Edítela para decir cuál empresa se la rebaja.')}</> }[formaDe(ver)]}</p></>}
        </section>}
        {ver.saldo > 0 && ver.cuota > 0 && !ver.tasa_sabida && <section className="panel"><h2>Su cuota</h2><p className="suave">Con el saldo de hoy le {faltan === 1 ? 'falta 1 cuota' : `faltan unas ${faltan} cuotas`}, sin contar intereses. Cada vez que pague, anote en cuánto quedó la deuda para que el dato sea exacto.</p></section>}
        {ver.saldo > 0 && ver.cuota > 0 && Boolean(ver.tasa_sabida) && <section className="panel"><h2>Su cuota</h2>
          {faltan == null ? <p className="nota-aviso">La cuota no alcanza a cubrir el interés: si sigue así, la deuda no baja.</p> : <>
            <div className="reparto" aria-hidden><span style={{ flexGrow: baja }} /><span style={{ flexGrow: interes + ver.cargo }} /></div>
            <div className="reparto-datos"><span><small>Baja la deuda</small><b><Dinero v={baja} m={ver.moneda} /></b></span>{ver.cargo > 0 && <span><small>Póliza o cargo</small><b><Dinero v={ver.cargo} m={ver.moneda} /></b></span>}<span><small>Se va en intereses</small><b><Dinero v={interes} m={ver.moneda} /></b></span></div>
            <p className="suave">{faltan === 1 ? 'Le falta 1 cuota' : `Le faltan unas ${faltan} cuotas`}{ver.tasa > 0 && <> y pagará cerca de <Dinero v={interesRestante(ver)} m={ver.moneda} /> más en intereses</>}.</p></>}
        </section>}
        {ver.saldo > 0 && <PagarMasRapido key={ver.id} d={ver} />}
        <section className="panel"><div className="panel-alto"><h2>Pagos</h2>{ver.pagos.length > 0 && <span className="suave">A intereses y cargos: <Dinero v={ver.pagos.reduce((t, p) => t + p.interes, 0)} m={ver.moneda} /></span>}</div>{ver.pagos.length === 0 ? <p className="suave">Todavía no hay pagos.</p> : <ul className="lista">{ver.pagos.map((p) => <li key={p.id}><span className="crece"><b>{fechaLarga(p.fecha)}</b><small>{p.salario_id && 'Rebajado del salario. '}{p.extra > 0 && 'Abono extraordinario. '}{p.capital < 0 ? <>La deuda subió <Dinero v={-p.capital} m={ver.moneda} /></> : <>Bajó la deuda <Dinero v={p.capital} m={ver.moneda} /></>}{p.interes > 0 && <>, intereses y cargos <Dinero v={p.interes} m={ver.moneda} /></>}</small></span><Dinero v={p.monto} m={ver.moneda} />{!p.movimiento_id && !p.salario_id && <Acciones nombre={`el pago del ${fechaLarga(p.fecha)}`} borrar={() => setQuitar(p)} />}</li>)}</ul>}</section>
        {ver.nota && <section className="panel"><h2>Nota</h2><p>{ver.nota}</p></section>}
      </> : deLugar.length > 0 ? <>
        <Link to="/deudas" className="volver"><ChevronLeft size={16} aria-hidden />Deudas</Link>
        <Encabezado titulo={deLugar[0]!.acreedor} bajada="Todo lo que debe en este lugar."><button type="button" className="boton primario" onClick={() => setEditar('nueva')}><Plus size={18} aria-hidden />Otra deuda aquí</button></Encabezado>
        <section className="deuda-alto resumen">
          <div><small>Debe aquí</small><b className="cifra"><Dinero v={suma((d) => d.saldo, vivasLugar)} /></b></div>
          <dl className="deuda-datos">
            <div><dt>Deudas pendientes</dt><dd>{vivasLugar.length}</dd></div>
            <div><dt>Paga por mes</dt><dd><Dinero v={suma((d) => d.cuota, vivasLugar)} /></dd></div>
            <div><dt>Próximo pago</dt><dd>{proxima(vivasLugar) ? `${fechaCorta(proximoPago(proxima(vivasLugar)!))}, ${proxima(vivasLugar)!.nombre}` : 'Sin cuotas'}</dd></div>
          </dl>
        </section>
        {deLugar.map((d) => (
          <article key={d.id} className="panel deuda" data-inactivo={!d.activo || undefined}>
            <div className="deuda-que"><Link className="crece sin-estilo" to={`/deudas/${d.id}`}><b>{d.nombre}</b></Link><span className="derecha"><small>{d.saldo > 0 ? 'Debe' : 'Cancelada'}</small><b className="cifra media"><Dinero v={d.saldo} m={d.moneda} /></b></span></div>
            <Avance d={d} /><Datos d={d} />
            {d.saldo > 0 && mesesRestantes(d) == null && d.cuota > 0 && <p className="nota-aviso">La cuota no alcanza a cubrir el interés.</p>}
            <div className="acciones"><Chip d={d} />{d.saldo > 0 && <button type="button" className="boton primario chico" onClick={() => setPagar(d)}>Registrar pago</button>}<Link className="boton chico" to={`/deudas/${d.id}`}>Ver detalle<ChevronRight size={15} aria-hidden /></Link><Acciones nombre={d.nombre} editar={() => setEditar(d)} borrar={() => setBorrar(d)} /></div>
          </article>))}
      </> : <>
      <Encabezado titulo="Deudas" bajada="A quién le debe y cuánto. Entre a cada uno para ver el detalle."><button type="button" className="boton primario" onClick={() => setEditar('nueva')}><Plus size={18} aria-hidden />Nueva deuda</button></Encabezado>
      {activas.length > 0 && <section className="deuda-alto resumen">
        <div><small>Debe en total</small><b className="cifra"><Dinero v={suma((d) => d.saldo)} /></b></div>
        <dl className="deuda-datos">
          <div><dt>Paga por mes</dt><dd><Dinero v={suma((d) => d.cuota)} /></dd></div>
          <div><dt>De eso, intereses</dt><dd><Dinero v={suma((d) => Math.min(interesDelMes(d), d.cuota))} /></dd></div>
          <div><dt>Próximo pago</dt><dd>{siguiente ? `${fechaCorta(proximoPago(siguiente))}, ${siguiente.nombre}` : 'Sin cuotas'}</dd></div>
        </dl>
      </section>}
      {data.length === 0 && <section className="panel"><Vacio titulo="No tiene deudas registradas">Agregue un préstamo, una compra a pagos o lo que deba. Si no sabe la tasa, basta con el saldo.</Vacio></section>}
      <div className="grupos">{grupos.map(({ l, vivas }) => {
        const d = l[0]!;
        const p = proxima(vivas);
        return (
          <Link key={d.id} className="panel grupo" to={rutaLugar(d)} data-inactivo={vivas.length === 0 || undefined}><span className="ficha" data-color={vivas.length ? 5 : 3} aria-hidden><Landmark size={18} /></span>
            <span className="crece"><b>{d.acreedor || d.nombre}</b><small>{!d.acreedor ? 'Sin indicar a quién' : l.length === 1 ? d.nombre : `${vivas.length} ${vivas.length === 1 ? 'deuda pendiente' : 'deudas pendientes'}`}</small></span>
            <span className="derecha"><small>{vivas.length ? 'Debe' : 'Cancelada'}</small><b className="cifra media"><Dinero v={suma((x) => x.saldo, vivas)} /></b></span>
            <span className="grupo-pie"><span className="suave">{suma((x) => x.cuota, vivas) > 0 && <>Paga <b><Dinero v={suma((x) => x.cuota, vivas)} /></b> por mes</>}{p && <>. Próximo pago: {fechaCorta(proximoPago(p))}</>}</span><ChevronRight size={17} aria-hidden /></span></Link>);
      })}</div></>}
      {editar && (
        <Ventana titulo={editar === 'nueva' ? 'Nueva deuda' : 'Editar deuda'} cerrar={() => setEditar(null)}>
          <Formulario boton="Guardar" cerrar={() => setEditar(null)} ocupado={accion.isPending}
            inicial={editar === 'nueva' ? { nombre: '', acreedor: deLugar[0]?.acreedor ?? '', moneda: principal, monto_inicial: 0, saldo: 0, tasa_sabida: false, tasa: 0, calculo: 'mes', cuota: 0, cargo: 0, dia: 1, inicio: hoy(), forma: 'aparte', empresa: '', activo: true, nota: '' } : { ...editar, calculo: editar.por_dias ? 'dias' : 'mes', tasa_sabida: Boolean(editar.tasa_sabida), forma: formaDe(editar), empresa: editar.empresa_id ? String(editar.empresa_id) : '', activo: Boolean(editar.activo) }}
            campos={[
              { n: 'acreedor', e: 'A quién le debe', t: 'texto', opcional: true, max: 80, sugerencias: lugares, ayuda: 'Banco, tienda o persona. Las deudas del mismo lugar se ven juntas.' }, { n: 'nombre', e: 'Qué debe', t: 'texto', media: true, ayuda: 'Por ejemplo, Préstamo personal.' }, { n: 'moneda', e: 'Moneda', t: 'lista', media: true, op: opcionesMoneda(tasas.data, principal) },
              { n: 'inicio', e: 'Cuándo la hizo', t: 'fecha', media: true }, { n: 'monto_inicial', e: 'Monto inicial', t: 'monto', media: true, opcional: true, ayuda: 'Si no lo recuerda, déjelo vacío.' },
              { n: 'saldo', e: 'Cuánto debe ahora', t: 'monto', media: true, opcional: editar !== 'nueva' }, { n: 'cuota', e: 'Cuota mensual', t: 'monto', media: true, opcional: true, ayuda: 'Todo lo que paga o le rebajan, con pólizas.' }, { n: 'cargo', e: 'De eso, póliza', t: 'monto', media: true, opcional: true, ayuda: 'La parte que no baja la deuda.' }, { n: 'dia', e: 'Día de pago', t: 'dia', media: true },
              { n: 'tasa_sabida', e: 'Sé la tasa de interés', t: 'si', ayuda: 'Si no la sabe, déjelo apagado y vaya anotando el saldo con cada pago.' }, { n: 'tasa', e: 'Interés anual (%)', t: 'numero', media: true, max: 200, si: (v) => Boolean(v.tasa_sabida) }, { n: 'calculo', e: 'Cómo le cobran el interés', t: 'lista', media: true, op: [['mes', 'Igual todos los meses'], ['dias', 'Por los días de cada mes']], si: (v) => Boolean(v.tasa_sabida), ayuda: (v) => v.calculo === 'dias' ? 'Sobre 365 días. Así lo hace la Junta de la UCR.' : 'La tasa anual entre 12. Si no está seguro, déjelo así.' },
              { n: 'forma', e: 'Cómo la paga', t: 'lista', op: [['aparte', 'Por aparte: yo anoto cada pago'], ['presupuesto', 'Agregar la cuota al presupuesto de cada mes'], ['planilla', 'Me la rebajan del salario']], si: (v) => v.moneda === 'CRC', ayuda: (v) => v.forma === 'planilla' ? 'Sale como deducción en cada salario nuevo y el pago se anota solo. Se quita de los presupuestos abiertos si no la ha pagado ahí.' : undefined },
              { n: 'empresa', e: 'Quién se la rebaja', t: 'lista', op: [['', 'Sin indicar'], ...empresas.map((e): [string, string] => [String(e.id), e.nombre])], si: (v) => v.moneda === 'CRC' && v.forma === 'planilla' && empresas.length > 1, opcional: true },
              { n: 'activo', e: 'Activa', t: 'si', si: () => editar !== 'nueva' }, { n: 'nota', e: 'Nota', t: 'nota', opcional: true },
            ]}
            guardar={(v) => { const cuerpo = Object.fromEntries(['nombre', 'acreedor', 'moneda', 'monto_inicial', 'saldo', 'tasa_sabida', 'tasa', 'cuota', 'cargo', 'dia', 'inicio', 'activo', 'nota'].map((k) => [k, v[k]])); accion.mutate({ ruta: editar === 'nueva' ? '/deudas' : `/deudas/${editar.id}`, metodo: editar === 'nueva' ? 'POST' : 'PUT', cuerpo: { ...cuerpo, por_dias: v.calculo === 'dias', en_presupuesto: v.moneda === 'CRC' && v.forma === 'presupuesto', en_planilla: v.moneda === 'CRC' && v.forma === 'planilla', empresa_id: Number(v.empresa) || null, tasa: Number(v.tasa) || 0 }, listo: 'Deuda guardada' }, { onSuccess: () => setEditar(null) }); }} />
        </Ventana>
      )}
      {pagar && (
        <Ventana titulo={`Pago a ${pagar.nombre}`} cerrar={() => setPagar(null)}>
          <Formulario boton="Registrar pago" cerrar={() => setPagar(null)} ocupado={accion.isPending} inicial={{ monto: pagar.cuota, fecha: hoy(), interes: interesDeCuota(pagar, hoy()) + pagar.cargo, queda: Math.max(0, pagar.saldo - pagar.cuota), nota: '', moneda: pagar.moneda }}
            alCambiar={(v, n) => (n === 'monto' ? { ...v, queda: Math.max(0, pagar.saldo - Number(v.monto)) } : n === 'fecha' && pagar.por_dias && v.fecha ? { ...v, interes: interesDeCuota(pagar, String(v.fecha)) + pagar.cargo } : v)}
            campos={[{ n: 'monto', e: 'Monto pagado', t: 'monto', grande: true }, { n: 'interes', e: 'De eso, a intereses y póliza', t: 'monto', opcional: true, media: true, ayuda: 'Estimado con el saldo de hoy. Corríjalo con su recibo.', si: () => Boolean(pagar.tasa_sabida) }, { n: 'queda', e: 'Cuánto debe después de pagar', t: 'monto', opcional: true, media: true, ayuda: 'Corríjalo con el saldo que le muestren. La diferencia se anota como intereses o cargos.', si: () => !pagar.tasa_sabida }, { n: 'fecha', e: 'Fecha', t: 'fecha', media: true }, { n: 'nota', e: 'Nota', t: 'nota', opcional: true }]}
            extra={() => formaDe(pagar) === 'presupuesto' ? <p className="nota-aviso">Este pago solo baja el saldo. Para que cuente en el mes, páguelo desde el presupuesto.</p> : formaDe(pagar) === 'planilla' ? <p className="nota-aviso">Lo que le rebajan de la planilla se anota solo al registrar el salario. Use esto únicamente para un pago adicional.</p> : null}
            guardar={(v) => accion.mutate({ ruta: `/deudas/${pagar.id}/pagos`, cuerpo: { monto: v.monto, ...(pagar.tasa_sabida ? { interes: v.interes } : { queda: v.queda }), fecha: v.fecha, nota: v.nota }, listo: 'Pago registrado' }, { onSuccess: () => setPagar(null) })} />
        </Ventana>
      )}
      {saldo && (
        <Ventana titulo={`Saldo de ${saldo.nombre}`} cerrar={() => setSaldo(null)}>
          <Formulario boton="Guardar saldo" cerrar={() => setSaldo(null)} ocupado={accion.isPending} inicial={{ saldo: saldo.saldo, moneda: saldo.moneda }}
            campos={[{ n: 'saldo', e: 'Cuánto debe hoy', t: 'monto', grande: true, opcional: true, ayuda: 'El que le muestra el banco o la tienda. No se anota como pago.' }]}
            guardar={(v) => accion.mutate({ ruta: `/deudas/${saldo.id}`, metodo: 'PATCH', cuerpo: { saldo: v.saldo }, listo: 'Saldo corregido' }, { onSuccess: () => setSaldo(null) })} />
        </Ventana>
      )}
      {borrar && <Borrar que="deuda" ruta={`/deudas/${borrar.id}`} listo="Deuda borrada" cerrar={() => setBorrar(null)} despues={() => navegar('/deudas')}>Se borrará “{borrar.nombre}” con sus pagos. No se puede deshacer. Si está en el presupuesto de algún mes no se puede borrar: ábrala con Editar y apague “Activa”.</Borrar>}
      {quitar && ver && <Borrar que="pago" ruta={`/deudas/pagos/${quitar.id}`} listo="Pago borrado" cerrar={() => setQuitar(null)}>Se borrará el pago de <b><Dinero v={quitar.monto} m={ver.moneda} /></b> del {fechaLarga(quitar.fecha)}{quitar.capital > 0 && <> y la deuda volverá a subir <Dinero v={quitar.capital} m={ver.moneda} /></>}.</Borrar>}
    </>
  );
}
