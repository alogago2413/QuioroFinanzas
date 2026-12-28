import { useState } from 'react';
import { useParams } from 'react-router';
import { Plus } from 'lucide-react';
import { hoy, nombreMes } from '../../../shared/fechas.ts';
import { formatoDinero } from '../../../shared/dinero.ts';
import { usar, usarAccion } from '../api.ts';
import type { Categoria, GastoFijo, Ingreso } from '../tipos.ts';
import { Borrar } from '../ui/borrar.tsx';
import { avisar } from '../ui/avisos.ts';
import { alDividir, camposDividir, LAS_DOS, partes } from '../dividir.ts';
import { Acciones, Carga, diaMandaQuincena, Dinero, Encabezado, Formulario, IconoCategoria, opcionesCategoria, QUINCENAS, Vacio, Ventana, type Campo, type Valores } from '../ui/base.tsx';

type Cual = 'ingresos' | 'gastos' | 'categorias';
const RUTA = { ingresos: '/ingresos', gastos: '/gastos-fijos', categorias: '/categorias' };
const TITULO = { ingresos: 'Ingresos fijos', gastos: 'Gastos fijos', categorias: 'Categorías' };
const BAJADA = { ingresos: 'Lo que recibe cada mes. Entra solo en los presupuestos nuevos.', gastos: 'Lo que paga cada mes. Entra solo en los presupuestos nuevos.', categorias: 'Los tipos de gasto con que agrupa lo que paga: comida, casa, transporte o lo que usted quiera.' };
const NUEVO = { ingresos: 'Nuevo ingreso', gastos: 'Nuevo gasto', categorias: 'Nueva categoría' };
const VACIO: Record<Cual, () => Valores> = {
  ingresos: () => ({ nombre: '', fuente: '', monto: 0, quincena: 1, dia: 15, desde: hoy().slice(0, 7), hasta: null, activo: true, nota: '' }),
  gastos: () => ({ nombre: '', categoria_id: null, sobre: false, monto: 0, quincena: 1, dia: 15, dia2: 30, activo: true, nota: '' }),
  categorias: () => ({ nombre: '', icono: 'etiqueta', color: 1, activo: true }),
};
const ACTIVO: Campo = { n: 'activo', e: 'Activo', t: 'si', ayuda: 'Apáguelo si por ahora no quiere que entre en los presupuestos nuevos.' };
const APLICAR: Campo = { n: 'aplicar', e: 'Cambiarlo también en los presupuestos que ya creó', t: 'si', ayuda: 'De este mes en adelante, donde no lo haya pagado o recibido ni lo haya ajustado a mano.', si: (v) => Boolean(v.id) && Boolean(v.activo) };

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
  const [borrar, setBorrar] = useState<{ id: number; nombre: string } | null>(null);
  if (!ingresos.data || !gastos.data || !categorias.data) return <Carga error={ingresos.error ?? gastos.error ?? categorias.error} />;
  const cat = new Map(categorias.data.map((c) => [c.id, c]));
  const mes = hoy().slice(0, 7);
  const vigente = (i: Ingreso) => Boolean(i.activo) && i.desde <= mes && (!i.hasta || i.hasta >= mes);
  const total = cual === 'ingresos' ? ingresos.data.filter(vigente).reduce((t, i) => t + i.monto, 0) : gastos.data.filter((g) => g.activo).reduce((t, g) => t + g.monto + g.monto2, 0);
  const campos: Record<Cual, Campo[]> = {
    ingresos: [
      { n: 'monto', e: 'Monto', t: 'monto', grande: true }, { n: 'nombre', e: 'Nombre', t: 'texto' }, { n: 'fuente', e: 'De dónde viene', t: 'texto', opcional: true },
      { n: 'dia', e: 'Día en que llega', t: 'dia', media: true }, { n: 'quincena', e: 'Quincena', t: 'segmento', op: QUINCENAS, media: true },
      { n: 'desde', e: 'Desde', t: 'mes', media: true }, { n: 'hasta', e: 'Hasta', t: 'mes', media: true, opcional: true, ayuda: 'Vacío si no tiene fin.' }, APLICAR, ACTIVO, { n: 'nota', e: 'Nota', t: 'nota', opcional: true },
    ],
    gastos: [
      { n: 'monto', e: 'Monto por mes', t: 'monto', grande: true }, { n: 'nombre', e: 'Nombre', t: 'texto' },
      { n: 'categoria_id', e: 'Categoría', t: 'lista', opcional: true, op: opcionesCategoria(categorias.data, editar?.categoria_id as number) },
      { n: 'sobre', e: 'Es un gasto variable', t: 'si', ayuda: 'Un límite para el mes. Las compras de esa categoría se suman solas.' },
      ...camposDividir(), APLICAR, ACTIVO, { n: 'nota', e: 'Nota', t: 'nota', opcional: true },
    ],
    categorias: [{ n: 'nombre', e: 'Nombre', t: 'texto', max: 60 }, { n: 'color', e: 'Color', t: 'color' }, { n: 'icono', e: 'Icono', t: 'icono' }, { ...ACTIVO, ayuda: 'Apáguela para dejar de usarla sin perder el historial.' }],
  };
  const guardar = (v: Valores) => {
    const cuerpo = Object.fromEntries(Object.keys(VACIO[cual]()).map((k) => [k, v[k]]));
    if (cual === 'ingresos') cuerpo.hasta = v.hasta || null;
    if (cual === 'gastos') Object.assign(cuerpo, partes(v, 'monto'));
    accion.mutate({ ruta: v.id ? `${RUTA[cual]}/${v.id}${v.aplicar && v.activo ? '?aplicar=1' : ''}` : RUTA[cual], metodo: v.id ? 'PUT' : 'POST', cuerpo }, { onSuccess: (r) => { setEditar(null); const n = Number(r.meses) || 0; avisar(n ? `Guardado, también en ${n} ${n === 1 ? 'presupuesto' : 'presupuestos'}` : 'Guardado'); } });
  };
  const abrir = (x: object) => setEditar({ ...(x as Valores), aplicar: true, activo: Boolean((x as Valores).activo), ...('sobre' in x ? { sobre: Boolean(x.sobre) } : {}), ...('monto2' in x && x.monto2 ? { quincena: LAS_DOS, monto: Number((x as GastoFijo).monto) + Number(x.monto2), primera: (x as GastoFijo).monto, segunda: x.monto2, dia2: (x as GastoFijo).dia2 || 30 } : {}) });
  const fila = (k: number, x: object, inactivo: boolean, izquierda: React.ReactNode, nombre: string, detalle: string, monto?: number) => (
    <li key={k} data-inactivo={inactivo || undefined}>{izquierda}<button type="button" className="crece sin-estilo" onClick={() => abrir(x)}><b>{nombre}</b><small>{detalle}</small></button>{monto != null && <Dinero v={monto} />}<Acciones nombre={nombre} editar={() => abrir(x)} borrar={() => setBorrar({ id: k, nombre })} /></li>
  );
  return (
    <>
      <Encabezado titulo={TITULO[cual]} bajada={BAJADA[cual]}><button type="button" className="boton primario" onClick={() => setEditar(VACIO[cual]())}><Plus size={18} aria-hidden />{NUEVO[cual]}</button></Encabezado>
      {cual !== 'categorias' && <p className="suave">{cual === 'ingresos' ? 'Este mes: ' : 'Activos por mes: '}<b><Dinero v={total} /></b></p>}
      <section className="panel"><ul className="lista">
        {cual === 'ingresos' && ingresos.data.map((i) => fila(i.id, i, !vigente(i), <span className="dia"><b>{i.dia}</b>{i.quincena === 1 ? 'I q.' : 'II q.'}</span>, i.nombre,
          [i.fuente, i.desde === i.hasta ? `Solo ${nombreMes(i.desde)}` : i.hasta ? `${nombreMes(i.desde)} a ${nombreMes(i.hasta)}` : `Desde ${nombreMes(i.desde)}`].filter(Boolean).join(', '), i.monto))}
        {cual === 'gastos' && gastos.data.map((g) => fila(g.id, g, !g.activo, <IconoCategoria c={g.categoria_id ? cat.get(g.categoria_id) : null} />, g.nombre,
          [g.categoria_id ? cat.get(g.categoria_id)?.nombre : 'Sin categoría', g.sobre ? 'variable' : g.monto2 ? `${formatoDinero(g.monto)} el ${g.dia} y ${formatoDinero(g.monto2)} el ${g.dia2 || 30}` : `día ${g.dia}`, !g.activo && 'inactivo'].filter(Boolean).join(', '), g.monto + g.monto2))}
        {cual === 'categorias' && categorias.data.map((c) => fila(c.id, c, !c.activo, <IconoCategoria c={c} />, c.nombre, c.activo ? 'Activa' : 'Inactiva'))}
      </ul>{(cual === 'ingresos' ? ingresos.data : cual === 'gastos' ? gastos.data : categorias.data).length === 0 && <Vacio titulo="Todavía no hay nada aquí" accion={<><button type="button" className="boton primario" onClick={() => setEditar(VACIO[cual]())}>{NUEVO[cual]}</button>{cual === 'categorias' && <button type="button" className="boton" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: '/categorias/sugeridas', listo: 'Categorías agregadas' })}>Agregar las más usadas</button>}</>} />}</section>
      {editar && <Ventana titulo={editar.id ? `Editar ${editar.nombre as string}` : NUEVO[cual]} cerrar={() => setEditar(null)}><Formulario campos={campos[cual]} inicial={editar} guardar={guardar} boton="Guardar" ocupado={accion.isPending} cerrar={() => setEditar(null)} alCambiar={cual === 'categorias' ? undefined : cual === 'gastos' ? alDividir('monto') : diaMandaQuincena} /></Ventana>}
      {borrar && <Borrar que={{ ingresos: 'ingreso fijo', gastos: 'gasto fijo', categorias: 'categoría' }[cual]} ruta={`${RUTA[cual]}/${borrar.id}`} listo={`${borrar.nombre}: ${cual === 'categorias' ? 'borrada' : 'borrado'}`} cerrar={() => setBorrar(null)} aplicar={cual === 'categorias' ? undefined : 'Quitarlo también de los presupuestos que ya creó'}>Se borrará “{borrar.nombre}”{cual === 'categorias' ? '. Si ya la usó en algún gasto no se puede borrar: ábrala con Editar y apague “Activo”.' : ' y no entrará en los presupuestos nuevos. Lo que ya pagó o recibió se conserva.'}</Borrar>}
    </>
  );
}
