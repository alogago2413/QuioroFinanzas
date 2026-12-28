import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ChevronLeft, Pencil, Plus, Trash2 } from 'lucide-react';
import { fechaLarga, hoy } from '../../../shared/fechas.ts';
import { usar, usarAccion } from '../api.ts';
import { usarMoneda } from '../cobro.ts';
import type { Categoria, Fondo, Tasa } from '../tipos.ts';
import { Borrar } from '../ui/borrar.tsx';
import { Acciones, Barra, Carga, Dinero, Encabezado, Formulario, opcionesCategoria, Vacio, Ventana, opcionesMoneda } from '../ui/base.tsx';

export default function Fondos() {
  const { data, error } = usar<Fondo[]>('/fondos');
  const tasas = usar<Tasa[]>('/tasas');
  const categorias = usar<Categoria[]>('/categorias');
  const accion = usarAccion();
  const principal = usarMoneda();
  const [editar, setEditar] = useState<Fondo | 'nuevo' | null>(null);
  const [mover, setMover] = useState<Fondo | null>(null);
  const { id } = useParams();
  const navegar = useNavigate();
  const [borrar, setBorrar] = useState<Fondo | null>(null);
  const [quitar, setQuitar] = useState<Fondo['movimientos'][number] | null>(null);
  if (!data) return <Carga error={error} />;
  const ver = data.find((f) => String(f.id) === id);
  const enColones = (f: Fondo) => Math.round(f.saldo * (f.moneda === 'CRC' ? 1 : tasas.data?.find((t) => t.moneda === f.moneda)?.compra ?? 0));
  const nombreCat = (id: number | null) => categorias.data?.find((c) => c.id === id)?.nombre ?? 'Sin categoría';
  const usos = ver ? [...Map.groupBy(ver.movimientos.filter((m) => m.monto < 0), (m) => nombreCat(m.categoria_id))].map(([n, l]) => [n, -l.reduce((t, m) => t + m.monto, 0)] as const).sort((a, b) => b[1] - a[1]) : [];
  return (
    <>
      {ver ? <>
        <Link to="/guardado" className="volver"><ChevronLeft size={16} aria-hidden />Dinero guardado</Link>
        <Encabezado titulo={ver.nombre} bajada={ver.lugar || undefined} antes={<i className="punto" data-color={ver.color} />}><button type="button" className="boton texto-peligro" onClick={() => setBorrar(ver)}><Trash2 size={15} aria-hidden />Borrar</button><button type="button" className="boton" onClick={() => setEditar(ver)}><Pencil size={15} aria-hidden />Editar</button><button type="button" className="boton primario" onClick={() => setMover(ver)}>Meter o sacar</button></Encabezado>
        <div className="kpis">
          <div data-tono="heroe"><span className="rot">Hay guardado</span><span className="valor"><Dinero v={ver.saldo} m={ver.moneda} /></span><small>{ver.moneda !== 'CRC' && <>Equivale a <Dinero v={enColones(ver)} /></>}</small></div>
          <div data-tono="entra"><span className="rot">Ha metido</span><span className="valor"><Dinero v={ver.movimientos.reduce((t, m) => t + Math.max(m.monto, 0), 0)} m={ver.moneda} /></span></div>
          <div data-tono="sale"><span className="rot">Ha sacado</span><span className="valor"><Dinero v={-ver.movimientos.reduce((t, m) => t + Math.min(m.monto, 0), 0)} m={ver.moneda} /></span></div>
        </div>
        <div className="dos"><section className="panel"><h2>Movimientos</h2><ul className="lista">{ver.movimientos.map((m) => <li key={m.id}><span className="crece"><b>{m.nota || (m.monto > 0 ? 'Entrada' : 'Salida')}</b><small>{fechaLarga(m.fecha)}{m.categoria_id && `, ${nombreCat(m.categoria_id)}`}</small></span><Dinero v={m.monto} m={ver.moneda} signo tono="auto" /><Acciones nombre={m.nota || 'movimiento'} borrar={() => setQuitar(m)} /></li>)}</ul></section>
          <section className="panel"><h2>En qué se ha usado</h2>{usos.length === 0 ? <p className="suave">Todavía no ha sacado nada.</p> : <>{usos.map(([n, t]) => <div key={n} className="medida"><div><span>{n}</span><Dinero v={t} m={ver.moneda} /></div><Barra valor={t} total={usos[0]![1]} /></div>)}</>}{ver.nota && <p className="suave">{ver.nota}</p>}</section></div>
      </> : <>
      <Encabezado titulo="Dinero guardado" bajada={<>En total, <b><Dinero v={data.filter((f) => f.activo).reduce((t, f) => t + enColones(f), 0)} /></b> al tipo de cambio de hoy.</>}><button type="button" className="boton primario" onClick={() => setEditar('nuevo')}><Plus size={18} aria-hidden />Nuevo fondo</button></Encabezado>
      {data.length === 0 && <section className="panel"><Vacio titulo="Guarde aparte lo que no quiere gastar" accion={<button type="button" className="boton primario" onClick={() => setEditar('nuevo')}>Crear un fondo</button>}>Un fondo de emergencia, dólares en efectivo, el marchamo. No necesita calendario.</Vacio></section>}
      <div className="rejilla">{data.map((f) => (
        <article key={f.id} className="panel" data-inactivo={!f.activo || undefined}>
          <div className="panel-alto"><h2><i className="punto" data-color={f.color} /><Link to={`/guardado/${f.id}`}>{f.nombre}</Link></h2></div>
          <p className="cifra media"><Dinero v={f.saldo} m={f.moneda} /></p>
          <p className="suave">{[f.lugar].filter(Boolean)}{f.moneda !== 'CRC' && <>{f.lugar && ', '}equivale a <Dinero v={enColones(f)} /></>}{!f.lugar && f.moneda === 'CRC' && `${f.movimientos.length} movimientos`}</p>
          <div className="acciones"><button type="button" className="boton primario chico" onClick={() => setMover(f)}>Meter o sacar</button><Link className="boton chico" to={`/guardado/${f.id}`}>Ver detalle</Link></div>
          <Acciones nombre={f.nombre} editar={() => setEditar(f)} borrar={() => setBorrar(f)} />
        </article>
      ))}</div></>}
      {editar && (
        <Ventana titulo={editar === 'nuevo' ? 'Nuevo fondo' : 'Editar fondo'} cerrar={() => setEditar(null)}>
          <Formulario boton="Guardar" cerrar={() => setEditar(null)} ocupado={accion.isPending}
            inicial={editar === 'nuevo' ? { nombre: '', lugar: '', moneda: principal, inicial: 0, color: 4, activo: true, nota: '' } : { ...editar, activo: Boolean(editar.activo) }}
            campos={[
              { n: 'nombre', e: 'Nombre', t: 'texto' }, { n: 'lugar', e: 'Dónde está', t: 'texto', opcional: true, media: true, max: 80 }, { n: 'moneda', e: 'Moneda', t: 'lista', media: true, op: opcionesMoneda(tasas.data, principal) },
              { n: 'inicial', e: 'Cuánto hay hoy', t: 'monto', opcional: true, si: () => editar === 'nuevo' }, { n: 'color', e: 'Color', t: 'color' }, { n: 'activo', e: 'Activo', t: 'si' }, { n: 'nota', e: 'Nota', t: 'nota', opcional: true },
            ]}
            guardar={(v) => { const cuerpo = { nombre: v.nombre, lugar: v.lugar, moneda: v.moneda, color: v.color, activo: v.activo, nota: v.nota, ...(editar === 'nuevo' ? { inicial: v.inicial, fecha: hoy() } : {}) }; accion.mutate({ ruta: editar === 'nuevo' ? '/fondos' : `/fondos/${editar.id}`, metodo: editar === 'nuevo' ? 'POST' : 'PUT', cuerpo, listo: 'Fondo guardado' }, { onSuccess: () => setEditar(null) }); }} />
        </Ventana>
      )}
      {mover && (
        <Ventana titulo={mover.nombre} cerrar={() => setMover(null)}>
          <Formulario boton="Registrar" cerrar={() => setMover(null)} ocupado={accion.isPending} inicial={{ tipo: 1, monto: 0, fecha: hoy(), categoria_id: null, nota: '', moneda: mover.moneda }}
            campos={[{ n: 'tipo', e: 'Movimiento', t: 'segmento', op: [[1, 'Meter'], [-1, 'Sacar']] }, { n: 'monto', e: 'Monto', t: 'monto', grande: true, ayuda: <>Hay <Dinero v={mover.saldo} m={mover.moneda} />.</> }, { n: 'categoria_id', e: 'En qué se usó', t: 'lista', opcional: true, op: opcionesCategoria(categorias.data), si: (v) => v.tipo === -1 }, { n: 'fecha', e: 'Fecha', t: 'fecha' }, { n: 'nota', e: 'Motivo', t: 'nota', opcional: true }]}
            guardar={(v) => accion.mutate({ ruta: `/fondos/${mover.id}/movimientos`, cuerpo: { fecha: v.fecha, monto: Number(v.tipo) * Number(v.monto), categoria_id: v.tipo === -1 ? v.categoria_id : null, nota: v.nota }, listo: 'Movimiento registrado' }, { onSuccess: () => setMover(null) })} />
        </Ventana>
      )}
      {borrar && <Borrar que="fondo" ruta={`/fondos/${borrar.id}`} listo="Fondo borrado" cerrar={() => setBorrar(null)} despues={() => navegar('/guardado')}>Se borrará “{borrar.nombre}” con sus {borrar.movimientos.length} movimientos. No se puede deshacer.</Borrar>}
      {quitar && ver && <Borrar que="movimiento" ruta={`/fondos/movimientos/${quitar.id}`} listo="Movimiento borrado" cerrar={() => setQuitar(null)}>Se borrará {quitar.monto > 0 ? 'la entrada' : 'la salida'} de <b><Dinero v={Math.abs(quitar.monto)} m={ver.moneda} /></b> del {fechaLarga(quitar.fecha)} y cambiará lo que hay guardado.</Borrar>}
    </>
  );
}
