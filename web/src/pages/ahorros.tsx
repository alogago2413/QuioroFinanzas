import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ChevronLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import { calendarioAhorro, type Cuota, type Frecuencia } from '../../../shared/ahorros.ts';
import { esFecha, fechaCorta, fechaLarga, hoy, sumarMeses } from '../../../shared/fechas.ts';
import { usar, usarAccion } from '../api.ts';
import { usarPago } from '../dividir.ts';
import { Borrar } from '../ui/borrar.tsx';
import { Acciones, Barra, Carga, Dinero, Encabezado, Formulario, Vacio, Ventana, type Valores } from '../ui/base.tsx';

interface Ahorro { id: number; nombre: string; meta: number; inicial: number; cuota: number; frecuencia: Frecuencia; dia1: number; dia2: number; inicio: string; fin: string; color: number; activo: number; nota: string; saldo: number; cuotas: Cuota[]; movimientos: { id: number; fecha: string; monto: number; fecha_cuota: string | null; nota: string }[] }
const plan = (v: Valores) => calendarioAhorro({ cuota: Number(v.cuota), frecuencia: v.frecuencia as Frecuencia, dia1: Number(v.dia1), dia2: Number(v.dia2), inicio: v.inicio as string, fin: v.fin as string });
const valido = (v: Valores) => esFecha(String(v.inicio)) && esFecha(String(v.fin));

export default function Ahorros() {
  const { data, error } = usar<Ahorro[]>('/ahorros');
  const { forma } = usarPago();
  const accion = usarAccion();
  const [editar, setEditar] = useState<Ahorro | 'nuevo' | null>(null);
  const [mover, setMover] = useState<Ahorro | null>(null);
  const { id } = useParams();
  const navegar = useNavigate();
  const [borrar, setBorrar] = useState<Ahorro | null>(null);
  const [quitar, setQuitar] = useState<Ahorro['movimientos'][number] | null>(null);
  if (!data) return <Carga error={error} />;
  const ver = data.find((a) => String(a.id) === id);
  const total = data.filter((a) => a.activo).reduce((t, a) => t + a.saldo, 0);
  const pagar = (a: Ahorro, c: Cuota) => accion.mutate({ ruta: `/ahorros/${a.id}/movimientos`, cuerpo: { fecha: hoy(), monto: c.planeado - c.pagado, fecha_cuota: c.fecha }, listo: `Cuota del ${fechaCorta(c.fecha)} registrada` });
  return (
    <>
      {ver ? <>
        <Link to="/ahorros" className="volver"><ChevronLeft size={16} aria-hidden />Ahorros</Link>
        <Encabezado titulo={ver.nombre} bajada={`Del ${fechaLarga(ver.inicio)} al ${fechaLarga(ver.fin)}`} antes={<i className="punto" data-color={ver.color} />}><button type="button" className="boton texto-peligro" onClick={() => setBorrar(ver)}><Trash2 size={15} aria-hidden />Borrar</button><button type="button" className="boton" onClick={() => setEditar(ver)}><Pencil size={15} aria-hidden />Editar</button><button type="button" className="boton primario" onClick={() => setMover(ver)}>Depositar o retirar</button></Encabezado>
        <div className="kpis">
          <div data-tono="heroe"><span className="rot">Ahorrado</span><span className="valor"><Dinero v={ver.saldo} /></span><small>{ver.inicial > 0 && <>Empezó con <Dinero v={ver.inicial} /></>}</small></div>
          {ver.meta > 0 && <div data-tono="ahorro"><span className="rot">Meta</span><span className="valor"><Dinero v={ver.meta} /></span><Barra valor={ver.saldo} total={ver.meta} /><small>{Math.min(100, Math.floor(ver.saldo / ver.meta * 100))} %, faltan <Dinero v={Math.max(ver.meta - ver.saldo, 0)} /></small></div>}
          <div data-tono="info"><span className="rot">Cuotas pagadas</span><span className="valor">{ver.cuotas.filter((c) => c.pagado >= c.planeado).length} de {ver.cuotas.length}</span><small><Dinero v={ver.cuota} /> cada {{ mensual: 'mes', quincenal: 'quincena', bisemanal: 'dos semanas', semanal: 'semana' }[ver.frecuencia]}</small></div>
        </div>
        <div className="dos iguales"><section className="panel"><h2>Calendario</h2><ul className="lista">{ver.cuotas.map((c) => { const lista = c.pagado >= c.planeado; return <li key={c.fecha}><span className="crece"><b>{fechaLarga(c.fecha)}</b><span className="estado" data-estado={lista ? 'hecho' : c.fecha < hoy() ? 'atrasado' : 'pendiente'}>{lista ? 'Pagada' : c.pagado ? 'Parcial' : c.fecha < hoy() ? 'Atrasada' : 'Pendiente'}</span></span><Dinero v={c.planeado} />{!lista && <button type="button" className="boton chico" disabled={accion.isPending} onClick={() => pagar(ver, c)}>Pagar</button>}</li>; })}</ul></section><section className="panel"><h2>Depósitos y retiros</h2>{ver.movimientos.length === 0 ? <p className="suave">Todavía no hay depósitos.</p> : <ul className="lista">{ver.movimientos.map((m) => <li key={m.id}><span className="crece"><b>{fechaLarga(m.fecha)}</b><small>{m.fecha_cuota ? `Cuota del ${fechaCorta(m.fecha_cuota)}` : m.monto > 0 ? 'Abono libre' : 'Retiro'}{m.nota && `, ${m.nota}`}</small></span><Dinero v={m.monto} signo tono="auto" /><Acciones nombre={`el movimiento del ${fechaLarga(m.fecha)}`} borrar={() => setQuitar(m)} /></li>)}</ul>}</section></div>
      </> : <>
      <Encabezado titulo="Ahorros" bajada={<>Lleva <b><Dinero v={total} /></b> en metas activas.</>}><button type="button" className="boton primario" onClick={() => setEditar('nuevo')}><Plus size={18} aria-hidden />Nuevo ahorro</button></Encabezado>
      {data.length === 0 && <section className="panel"><Vacio titulo="Póngale nombre a su próxima meta" accion={<button type="button" className="boton primario" onClick={() => setEditar('nuevo')}>Crear un ahorro</button>}>Defina cuánto aparta y cada cuánto. Quioro arma el calendario y lo suma a su presupuesto.</Vacio></section>}
      <div className="rejilla">{data.map((a) => {
        const siguiente = a.cuotas.find((c) => c.pagado < c.planeado);
        const vencidas = a.cuotas.filter((c) => c.fecha < hoy() && c.pagado < c.planeado);
        return (
          <article key={a.id} className="panel" data-inactivo={!a.activo || undefined}>
            <div className="panel-alto"><h2><i className="punto" data-color={a.color} /><Link to={`/ahorros/${a.id}`}>{a.nombre}</Link></h2></div>
            <p className="cifra media"><Dinero v={a.saldo} /></p>
            {a.meta > 0 && <div className="medida"><div><span>{Math.min(100, Math.floor(a.saldo / a.meta * 100))} % de la meta</span><Dinero v={a.meta} /></div><Barra valor={a.saldo} total={a.meta} tono="positivo" /></div>}
            <p className="suave">{vencidas.length > 0 ? <span className="estado" data-estado="atrasado">{vencidas.length} {vencidas.length === 1 ? 'cuota atrasada' : 'cuotas atrasadas'}</span> : siguiente ? <>Próxima: <Dinero v={siguiente.planeado - siguiente.pagado} /> el {fechaCorta(siguiente.fecha)}</> : a.cuotas.length ? 'Todas las cuotas al día' : 'Sin calendario'}</p>
            <div className="acciones">{siguiente && <button type="button" className="boton primario chico" disabled={accion.isPending} onClick={() => pagar(a, siguiente)}>Pagar cuota</button>}<button type="button" className="boton chico" onClick={() => setMover(a)}>Depositar o retirar</button><Link className="boton chico" to={`/ahorros/${a.id}`}>Ver detalle</Link></div>
            <Acciones nombre={a.nombre} editar={() => setEditar(a)} borrar={() => setBorrar(a)} />
          </article>
        );
      })}</div></>}
      {editar && (
        <Ventana titulo={editar === 'nuevo' ? 'Nuevo ahorro' : 'Editar ahorro'} cerrar={() => setEditar(null)}>
          <Formulario boton="Guardar" cerrar={() => setEditar(null)} ocupado={accion.isPending}
            inicial={editar === 'nuevo' ? { nombre: '', meta: 0, inicial: 0, cuota: 0, frecuencia: forma, dia1: 14, dia2: 28, inicio: hoy(), fin: `${sumarMeses(hoy().slice(0, 7), 11)}-28`, color: 3, activo: true, nota: '' } : { ...editar, activo: Boolean(editar.activo) }}
            alCambiar={(v, n) => (['cuota', 'frecuencia', 'inicio', 'fin', 'dia1', 'dia2', 'inicial'].includes(n) && valido(v) ? { ...v, meta: Number(v.inicial) + plan(v).length * Number(v.cuota) } : v)}
            campos={[
              { n: 'nombre', e: 'Nombre', t: 'texto' }, { n: 'cuota', e: 'Cuánto aparta cada vez', t: 'monto', grande: true },
              { n: 'frecuencia', e: '¿Cada cuánto?', t: 'segmento', op: [['mensual', 'Mes'], ['quincenal', 'Quincena'], ['bisemanal', '2 semanas'], ['semanal', 'Semana']] },
              { n: 'dia1', e: 'Día del aporte', t: 'dia', media: true, si: (v) => v.frecuencia === 'mensual' }, { n: 'dia1', e: 'Día, I quincena', t: 'dia', media: true, si: (v) => v.frecuencia === 'quincenal' }, { n: 'dia2', e: 'Día, II quincena', t: 'dia', media: true, si: (v) => v.frecuencia === 'quincenal' },
              { n: 'inicio', e: 'Desde', t: 'fecha', media: true }, { n: 'fin', e: 'Hasta', t: 'fecha', media: true }, { n: 'inicial', e: 'Ya tenía ahorrado', t: 'monto', opcional: true, media: true },
              { n: 'meta', e: 'Meta', t: 'monto', opcional: true, media: true, ayuda: 'Se calcula sola; puede cambiarla.' }, { n: 'color', e: 'Color', t: 'color' }, { n: 'activo', e: 'Activo', t: 'si' },
            ]}
            extra={(v) => valido(v) && Number(v.cuota) > 0 && <p className="nota-ok">{plan(v).length} aportes. Al final tendrá <Dinero v={Number(v.inicial) + plan(v).length * Number(v.cuota)} />.</p>}
            guardar={(v) => { const cuerpo = Object.fromEntries(['nombre', 'meta', 'inicial', 'cuota', 'frecuencia', 'dia1', 'dia2', 'inicio', 'fin', 'color', 'activo', 'nota'].map((k) => [k, v[k]])); accion.mutate({ ruta: editar === 'nuevo' ? '/ahorros' : `/ahorros/${editar.id}`, metodo: editar === 'nuevo' ? 'POST' : 'PUT', cuerpo, listo: 'Ahorro guardado' }, { onSuccess: () => setEditar(null) }); }} />
        </Ventana>
      )}
      {mover && (
        <Ventana titulo={mover.nombre} cerrar={() => setMover(null)}>
          <Formulario boton="Registrar" cerrar={() => setMover(null)} ocupado={accion.isPending} inicial={{ tipo: 1, monto: 0, fecha: hoy(), nota: '' }}
            campos={[{ n: 'tipo', e: 'Movimiento', t: 'segmento', op: [[1, 'Depositar'], [-1, 'Retirar']] }, { n: 'monto', e: 'Monto', t: 'monto', grande: true, ayuda: <>Tiene <Dinero v={mover.saldo} />. No marca cuotas del calendario.</> }, { n: 'fecha', e: 'Fecha', t: 'fecha' }, { n: 'nota', e: 'Nota', t: 'nota', opcional: true }]}
            guardar={(v) => accion.mutate({ ruta: `/ahorros/${mover.id}/movimientos`, cuerpo: { fecha: v.fecha, monto: Number(v.tipo) * Number(v.monto), nota: v.nota }, listo: Number(v.tipo) > 0 ? 'Depósito registrado' : 'Retiro registrado' }, { onSuccess: () => setMover(null) })} />
        </Ventana>
      )}
      {borrar && <Borrar que="ahorro" ruta={`/ahorros/${borrar.id}`} listo="Ahorro borrado" cerrar={() => setBorrar(null)} despues={() => navegar('/ahorros')}>{borrar.movimientos.length > 0 ? <>“{borrar.nombre}” ya tiene depósitos. Para borrarlo, quite primero cada depósito en Ver detalle. Si solo quiere dejar de usarlo, ábralo con Editar y apague “Activo”.</> : <>Se borrará “{borrar.nombre}”, también de los presupuestos donde está. No se puede deshacer.</>}</Borrar>}
      {quitar && <Borrar que="movimiento" ruta={`/ahorros/movimientos/${quitar.id}`} listo="Movimiento borrado" cerrar={() => setQuitar(null)}>Se borrará {quitar.monto > 0 ? 'el depósito' : 'el retiro'} de <b><Dinero v={Math.abs(quitar.monto)} /></b> del {fechaLarga(quitar.fecha)}{quitar.fecha_cuota && ', y esa cuota volverá a quedar pendiente'}.</Borrar>}
    </>
  );
}
