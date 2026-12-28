import { useState } from 'react';
import { useParams } from 'react-router';
import { Plus } from 'lucide-react';
import { hoy, nombreMes } from '../../../shared/fechas.ts';
import { usar, usarAccion } from '../api.ts';
import type { Categoria, GastoFijo, Ingreso } from '../tipos.ts';
import { Carga, Confirmar, diaMandaQuincena, Dinero, Encabezado, Formulario, IconoCategoria, opcionesCategoria, QUINCENAS, Vacio, Ventana, type Campo, type Valores } from '../ui/base.tsx';

type Cual = 'ingresos' | 'gastos' | 'categorias';
const RUTA = { ingresos: '/ingresos', gastos: '/gastos-fijos', categorias: '/categorias' };
const TITULO = { ingresos: 'Ingresos fijos', gastos: 'Gastos fijos', categorias: 'Categorías' };
const BAJADA = { ingresos: 'Lo que recibe cada mes. Entra solo en los presupuestos nuevos.', gastos: 'Lo que paga cada mes. Entra solo en los presupuestos nuevos.', categorias: 'Los tipos de gasto con que agrupa lo que paga: comida, casa, transporte o lo que usted quiera.' };
const NUEVO = { ingresos: 'Nuevo ingreso', gastos: 'Nuevo gasto', categorias: 'Nueva categoría' };
const VACIO: Record<Cual, () => Valores> = {
  ingresos: () => ({ nombre: '', fuente: '', monto: 0, quincena: 1, dia: 15, desde: hoy().slice(0, 7), hasta: null, activo: true, nota: '' }),
  gastos: () => ({ nombre: '', categoria_id: null, sobre: false, monto: 0, quincena: 1, dia: 1, monto2: 0, dia2: 0, activo: true, nota: '' }),
  categorias: () => ({ nombre: '', icono: 'etiqueta', color: 1, activo: true }),
};
const ACTIVO: Campo = { n: 'activo', e: 'Activo', t: 'si', ayuda: 'Solo lo activo entra en los planes nuevos.' };

export default function Catalogos() {
  const { cual } = useParams();
  return <Catalogo key={cual} />;
}
function Catalogo() {
  const { cual: param } = useParams();
  const cual: Cual = param === 'gastos' || param === 'categorias' ? param : 'ingresos';
  const ingresos = usar<Ingreso[]>('/ingresos');
  const gastos = usar<GastoFijo[]>('/gastos-fijos');
  const categorias = usar<Categoria[]>('/categorias');
  const accion = usarAccion();
  const [editar, setEditar] = useState<(Valores & { id?: number }) | null>(null);
  const [borrar, setBorrar] = useState(false);
  if (!ingresos.data || !gastos.data || !categorias.data) return <Carga error={ingresos.error ?? gastos.error ?? categorias.error} />;
  const cat = new Map(categorias.data.map((c) => [c.id, c]));
  const mes = hoy().slice(0, 7);
  const vigente = (i: Ingreso) => Boolean(i.activo) && i.desde <= mes && (!i.hasta || i.hasta >= mes);
  const total = cual === 'ingresos' ? ingresos.data.filter(vigente).reduce((t, i) => t + i.monto, 0) : gastos.data.filter((g) => g.activo).reduce((t, g) => t + g.monto + g.monto2, 0);
  const campos: Record<Cual, Campo[]> = {
    ingresos: [
      { n: 'monto', e: 'Monto', t: 'monto', grande: true }, { n: 'nombre', e: 'Nombre', t: 'texto' }, { n: 'fuente', e: 'De dónde viene', t: 'texto', opcional: true },
      { n: 'dia', e: 'Día en que llega', t: 'dia', media: true }, { n: 'quincena', e: 'Quincena', t: 'segmento', op: QUINCENAS, media: true },
      { n: 'desde', e: 'Desde', t: 'mes', media: true }, { n: 'hasta', e: 'Hasta', t: 'mes', media: true, opcional: true, ayuda: 'Vacío si no tiene fin.' }, ACTIVO, { n: 'nota', e: 'Nota', t: 'nota', opcional: true },
    ],
    gastos: [
      { n: 'monto', e: 'Monto por mes', t: 'monto', grande: true, ayuda: 'Si lo paga en dos partes, aquí va solo la primera.' }, { n: 'nombre', e: 'Nombre', t: 'texto' },
      { n: 'categoria_id', e: 'Categoría', t: 'lista', opcional: true, op: opcionesCategoria(categorias.data, editar?.categoria_id as number) },
      { n: 'sobre', e: 'Es un gasto variable', t: 'si', ayuda: 'Un límite para el mes. Las compras de esa categoría se suman solas.' },
      { n: 'dia', e: 'Día de pago', t: 'dia', media: true, si: (v) => !v.sobre }, { n: 'quincena', e: 'Quincena', t: 'segmento', op: QUINCENAS, media: true, si: (v) => !v.sobre },
      { n: 'monto2', e: 'Segunda parte, en la II quincena', t: 'monto', opcional: true, media: true, si: (v) => !v.sobre && v.quincena === 1 }, { n: 'dia2', e: 'Día de la segunda parte', t: 'dia', opcional: true, media: true, si: (v) => !v.sobre && Number(v.monto2) > 0 },
      ACTIVO, { n: 'nota', e: 'Nota', t: 'nota', opcional: true },
    ],
    categorias: [{ n: 'nombre', e: 'Nombre', t: 'texto', max: 60 }, { n: 'color', e: 'Color', t: 'color' }, { n: 'icono', e: 'Icono', t: 'icono' }, { ...ACTIVO, ayuda: 'Apáguela para dejar de usarla sin perder el historial.' }],
  };
  const guardar = (v: Valores) => {
    const cuerpo = Object.fromEntries(Object.keys(VACIO[cual]()).map((k) => [k, v[k]]));
    if (cual === 'ingresos') cuerpo.hasta = v.hasta || null;
    if (cual === 'gastos' && (v.sobre || v.quincena === 2 || !v.monto2)) { cuerpo.monto2 = 0; cuerpo.dia2 = 0; }
    accion.mutate({ ruta: v.id ? `${RUTA[cual]}/${v.id}` : RUTA[cual], metodo: v.id ? 'PUT' : 'POST', cuerpo, listo: 'Guardado' }, { onSuccess: () => setEditar(null) });
  };
  const abrir = (x: object) => setEditar({ ...(x as Valores), activo: Boolean((x as Valores).activo), ...('sobre' in x ? { sobre: Boolean(x.sobre) } : {}) });
  const fila = (k: number, x: object, inactivo: boolean, izquierda: React.ReactNode, nombre: string, detalle: string, monto?: number) => (
    <li key={k} data-inactivo={inactivo || undefined}>{izquierda}<button type="button" className="crece sin-estilo" onClick={() => abrir(x)}><b>{nombre}</b><small>{detalle}</small></button>{monto != null && <Dinero v={monto} />}</li>
  );
  return (
    <>
      <Encabezado titulo={TITULO[cual]} bajada={BAJADA[cual]}><button type="button" className="boton primario" onClick={() => setEditar(VACIO[cual]())}><Plus size={18} aria-hidden />{NUEVO[cual]}</button></Encabezado>
      {cual !== 'categorias' && <p className="suave">{cual === 'ingresos' ? 'Este mes: ' : 'Activos por mes: '}<b><Dinero v={total} /></b></p>}
      <section className="panel"><ul className="lista">
        {cual === 'ingresos' && ingresos.data.map((i) => fila(i.id, i, !vigente(i), <span className="dia"><b>{i.dia}</b>{i.quincena === 1 ? 'I q.' : 'II q.'}</span>, i.nombre,
          [i.fuente, i.desde === i.hasta ? `Solo ${nombreMes(i.desde)}` : i.hasta ? `${nombreMes(i.desde)} a ${nombreMes(i.hasta)}` : `Desde ${nombreMes(i.desde)}`].filter(Boolean).join(', '), i.monto))}
        {cual === 'gastos' && gastos.data.map((g) => fila(g.id, g, !g.activo, <IconoCategoria c={g.categoria_id ? cat.get(g.categoria_id) : null} />, g.nombre,
          [g.categoria_id ? cat.get(g.categoria_id)?.nombre : 'Sin categoría', g.sobre ? 'variable' : g.monto2 ? `días ${g.dia} y ${g.dia2 || 30}` : `día ${g.dia}`, !g.activo && 'inactivo'].filter(Boolean).join(', '), g.monto + g.monto2))}
        {cual === 'categorias' && categorias.data.map((c) => fila(c.id, c, !c.activo, <IconoCategoria c={c} />, c.nombre, c.activo ? 'Activa' : 'Inactiva'))}
      </ul>{(cual === 'ingresos' ? ingresos.data : cual === 'gastos' ? gastos.data : categorias.data).length === 0 && <Vacio titulo="Todavía no hay nada aquí" accion={<><button type="button" className="boton primario" onClick={() => setEditar(VACIO[cual]())}>{NUEVO[cual]}</button>{cual === 'categorias' && <button type="button" className="boton" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: '/categorias/sugeridas', listo: 'Categorías agregadas' })}>Agregar las más usadas</button>}</>} />}</section>
      {editar && !borrar && <Ventana titulo={editar.id ? `Editar ${editar.nombre as string}` : NUEVO[cual]} cerrar={() => setEditar(null)}><Formulario campos={campos[cual]} inicial={editar} guardar={guardar} boton="Guardar" ocupado={accion.isPending} cerrar={() => setEditar(null)} alCambiar={cual === 'categorias' ? undefined : diaMandaQuincena} borrar={editar.id ? () => setBorrar(true) : undefined} /></Ventana>}
      {editar && borrar && <Confirmar titulo="Borrar" boton="Borrar" cerrar={() => setBorrar(false)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `${RUTA[cual]}/${editar.id}`, metodo: 'DELETE', listo: 'Borrado' }, { onSuccess: () => setEditar(null), onSettled: () => setBorrar(false) })}><p>Se borrará “{editar.nombre as string}”. Los meses que ya lo tienen no cambian.</p></Confirmar>}
    </>
  );
}
