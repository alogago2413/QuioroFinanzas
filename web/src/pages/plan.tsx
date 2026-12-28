import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ChevronLeft, Ellipsis, FileText, Lock, Plus } from 'lucide-react';
import { formatoDinero } from '../../../shared/dinero.ts';
import { fechaCorta, fechaEnMes, hoy, nombreMes, sumarMeses } from '../../../shared/fechas.ts';
import { finDe, periodoDeFecha, type FormaPago } from '../../../shared/periodos.ts';
import { parteDelPlan, pendienteDe, type MovimientoPlan, type Partida, type ResumenMes } from '../../../shared/presupuesto.ts';
import { usar, usarAccion } from '../api.ts';
import type { Categoria, Cuenta, Estado } from '../tipos.ts';
import { alDividir, camposCuando, partes, usarPago } from '../dividir.ts';
import { CompartirPdf } from '../ui/compartir-pdf.tsx';
import { Barra, CampoMonto, Carga, Confirmar, diaMandaQuincena, Dinero, Encabezado, formasDePago, Formulario, IconoCategoria, MesNav, opcionesCategoria, Pestanas, Vacio, Ventana } from '../ui/base.tsx';
import { CampoFecha } from '../ui/fecha.tsx';
import { Cauce } from '../ui/graficos.tsx';
import { Bloque, BorrarMovimiento, EditarMovimiento, Fila, FilaExtra, HECHO, porCategoria, QuitarLinea, Tipo, VERBO, type Contexto } from './plan-lineas.tsx';

const suma = <T,>(l: T[], f: (x: T) => number) => l.reduce((t, x) => t + f(x), 0);

export interface DatosMes {
  mes: string; existe: boolean; cerrado: boolean; nota: string; forma: FormaPago; partidas: Partida[]; resumen: ResumenMes;
  movimientos: MovimientoPlan[];
}
export function RegistrarPartida({ p, mes, cerrar }: { p: Partida; mes: string; cerrar: () => void }) {
  const cuentas = usar<Cuenta[]>('/cuentas');
  const accion = usarAccion();
  const enMes = hoy().startsWith(mes) ? hoy() : fechaEnMes(mes, p.dia);
  if (!cuentas.data) return <Ventana titulo={`${VERBO[p.tipo]} ${p.nombre}`} cerrar={cerrar}><Carga error={cuentas.error} /></Ventana>;
  return (
    <Ventana titulo={`${VERBO[p.tipo]}: ${p.nombre}`} cerrar={cerrar}>
      <Formulario boton={VERBO[p.tipo]} cerrar={cerrar} ocupado={accion.isPending}
        inicial={{ monto: pendienteDe(p) || p.planeado, fecha: enMes, cuenta_id: null, completo: true, nota: '' }}
        campos={[
          { n: 'monto', e: 'Monto', t: 'monto', grande: true, ayuda: <>Presupuestado: <Dinero v={p.planeado} /></> }, { n: 'fecha', e: 'Fecha', t: 'fecha', media: true },
          { n: 'cuenta_id', e: p.tipo === 'ingreso' ? 'Entró a' : 'Pagado con', t: 'lista', opcional: true, media: true, op: formasDePago(cuentas.data), si: () => p.tipo !== 'ahorro' },
          { n: 'completo', e: 'Con esto queda completo', t: 'si', ayuda: 'Apáguelo si es solo una parte y falta el resto.' }, { n: 'nota', e: 'Nota', t: 'nota', opcional: true },
        ]}
        guardar={(v) => accion.mutate({ ruta: `/partidas/${p.id}/registro`, cuerpo: v, listo: `${p.nombre}: ${HECHO[p.tipo].toLowerCase()}` }, { onSuccess: cerrar })} />
    </Ventana>
  );
}

export function EditorPartida({ p, mes, tipo, dividida, cerrar }: { p?: Partida; mes: string; tipo: 'ingreso' | 'gasto'; dividida?: boolean; cerrar: () => void }) {
  const categorias = usar<Categoria[]>('/categorias');
  const accion = usarAccion();
  const pago = usarPago();
  const conCategoria = p ? p.tipo === 'gasto' : tipo === 'gasto';
  return (
    <Ventana titulo={p ? 'Ajustar línea del presupuesto' : tipo === 'ingreso' ? 'Agregar ingreso' : 'Agregar gasto'} cerrar={cerrar}>
      <Formulario boton="Guardar" cerrar={cerrar} ocupado={accion.isPending} alCambiar={conCategoria ? alDividir('planeado') : diaMandaQuincena}
        inicial={{ nombre: '', categoria_id: null, sobre: false, planeado: 0, quincena: 1, dia: 1, repetir: false, dia2: 30, ...p }}
        campos={[
          { n: 'planeado', e: 'Monto', t: 'monto', grande: true }, { n: 'nombre', e: 'Nombre', t: 'texto' },
          { n: 'categoria_id', e: 'Categoría', t: 'lista', opcional: true, op: opcionesCategoria(categorias.data, p?.categoria_id), si: () => conCategoria },
          { n: 'sobre', e: 'Es un gasto variable', t: 'si', ayuda: 'Las compras de esta categoría se suman solas, como en el súper o la gasolina.', si: () => conCategoria },
          ...camposCuando(pago, conCategoria ? 'gasto' : 'ingreso', pago.forma === 'quincenal' && conCategoria && !dividida),
          { n: 'repetir', e: 'Repetir todos los meses', t: 'si', ayuda: 'Se agrega también a sus ingresos y gastos fijos, y saldrá en los presupuestos nuevos.', si: () => !p },
        ]}
        guardar={(v) => {
          const x = partes(v, 'planeado');
          const cuerpo = { nombre: v.nombre, categoria_id: v.categoria_id, sobre: Boolean(v.sobre), planeado: x.monto, quincena: x.quincena, dia: x.dia, segunda: x.monto2 ? { planeado: x.monto2, dia: x.dia2 } : null, ...(p ? {} : { tipo, repetir: Boolean(v.repetir) }) };
          accion.mutate({ ruta: p ? `/partidas/${p.id}` : `/meses/${mes}/partidas`, metodo: p ? 'PUT' : 'POST', cuerpo, listo: 'Presupuesto actualizado' }, { onSuccess: cerrar });
        }} />
    </Ventana>
  );
}

/** Con cuánto dinero arrancó el mes. Propone lo que quedó en el anterior. */
export function EditorInicial({ mes, actual, cerrar }: { mes: string; actual: number; cerrar: () => void }) {
  const anterior = sumarMeses(mes, -1);
  const previo = usar<DatosMes>(`/meses/${anterior}`);
  const accion = usarAccion();
  if (!previo.data) return <Ventana titulo="Saldo inicial" cerrar={cerrar}><Carga error={previo.error} /></Ventana>;
  const quedo = previo.data.existe ? previo.data.resumen.al_cierre : 0;
  return (
    <Ventana titulo="Saldo inicial" cerrar={cerrar}>
      <Formulario boton="Guardar" cerrar={cerrar} ocupado={accion.isPending} inicial={{ inicial: actual || Math.max(quedo, 0) }}
        campos={[{ n: 'inicial', e: `Con cuánto empezó ${nombreMes(mes, false)}`, t: 'monto', grande: true, ayuda: quedo > 0 ? `Según su presupuesto, en ${nombreMes(anterior, false)} le quedaron ${formatoDinero(quedo)}. Revise que coincida con su banco.` : 'El dinero que tenía disponible el día 1, sin contar ahorros.' }]}
        guardar={(v) => accion.mutate({ ruta: `/meses/${mes}`, metodo: 'PATCH', cuerpo: { inicial: v.inicial }, listo: 'Saldo inicial guardado' }, { onSuccess: cerrar })} />
    </Ventana>
  );
}
/** Crear un presupuesto: para qué mes, de dónde salen las líneas y con cuánto se empieza. */
export function NuevoPresupuesto({ mes: propuesto, cerrar }: { mes: string; cerrar: () => void }) {
  const accion = usarAccion();
  const navegar = useNavigate();
  const [mes, setMes] = useState(propuesto);
  const [base, setBase] = useState<'fijos' | 'copiar' | 'vacio'>('fijos');
  const [origen, setOrigen] = useState(sumarMeses(propuesto, -1));
  const [inicial, setInicial] = useState(0);
  const actual = usar<DatosMes>(`/meses/${mes}`, /^\d{4}-\d{2}$/.test(mes));
  const existe = actual.data?.existe ?? false;
  const cerrado = actual.data?.cerrado ?? false;
  const abrir = () => { cerrar(); navegar(`/plan/${mes}`); };
  const crear = (reemplazar: boolean) => accion.mutate({ ruta: '/meses', cuerpo: { mes, vacio: base === 'vacio', copiar_de: base === 'copiar' ? origen : null, inicial, reemplazar }, listo: `Presupuesto de ${nombreMes(mes, false)} creado` }, { onSuccess: abrir });
  const opcion = (v: typeof base, titulo: string, texto: string) => <label className="opcion"><input type="radio" name="base" checked={base === v} onChange={() => setBase(v)} /><span><b>{titulo}</b><small>{texto}</small></span></label>;
  return (
    <Ventana titulo="Nuevo presupuesto" cerrar={cerrar}>
      <form onSubmit={(e) => { e.preventDefault(); if (!existe) crear(false); }}>
        <div className="cuerpo campos">
          <div className="campo"><label htmlFor="np-mes">Mes</label><CampoFecha id="np-mes" tipo="mes" required valor={mes} cambiar={(e) => { setMes(e); if (e) setOrigen(sumarMeses(e, -1)); }} /></div>
          {existe && <div className="nota-aviso"><b>{nombreMes(mes)} ya tiene presupuesto{cerrado ? ' y está cerrado' : ''}.</b> {cerrado ? 'Ábralo y vuelva a habilitarlo si quiere cambiarlo.' : 'Puede abrirlo y ajustarlo, o empezarlo de nuevo con lo que escoja aquí. Lo ya pagado o recibido se conserva y vuelve a la línea que se llame igual; lo demás queda como extra.'}</div>}
          <fieldset className="opciones"><legend className="rotulo">Empezar con</legend>
            {opcion('fijos', 'Mis ingresos y gastos fijos', 'Trae lo que se repite cada mes, sus ahorros y las cuotas de deudas.')}
            {opcion('copiar', 'Una copia de otro mes', 'Las mismas líneas y montos, sin lo pagado.')}
            {base === 'copiar' && <CampoFecha tipo="mes" required aria-label="Mes que quiere copiar" valor={origen} cambiar={(e) => setOrigen(e)} />}
            {opcion('vacio', 'En blanco', 'Usted agrega cada ingreso y cada gasto.')}
          </fieldset>
          <div className="campo"><label htmlFor="np-inicial">Dinero disponible al empezar el mes <i>(opcional)</i></label><CampoMonto id="np-inicial" valor={inicial} cambiar={setInicial} /></div>
        </div>
        <footer>{existe && !cerrado && <button type="button" className="boton texto-peligro" disabled={accion.isPending} onClick={() => crear(true)}>Empezar de nuevo</button>}<button type="button" className="boton" onClick={cerrar}>Cancelar</button>
          {existe ? <button type="button" className="boton primario" onClick={abrir}>Abrir el que existe</button> : <button type="submit" className="boton primario" disabled={accion.isPending || !actual.data}>Crear presupuesto</button>}</footer>
      </form>
    </Ventana>
  );
}

function PdfMes({ d, cerrar }: { d: DatosMes; cerrar: () => void }) {
  const categorias = usar<Categoria[]>('/categorias');
  const nombre = usar<Estado>('/acceso/estado').data?.usuario?.nombre ?? '';
  if (!categorias.data) return <Ventana titulo="Compartir en PDF" cerrar={cerrar}><Carga error={categorias.error} /></Ventana>;
  return <CompartirPdf titulo={`Presupuesto de ${nombreMes(d.mes)}`} cerrar={cerrar} preparar={async () => (await import('../pdf.ts')).pdfPresupuesto(d, nombre, (id) => categorias.data.find((c) => c.id === id)?.nombre)} />;
}

/** `p1`, `p2`…: una parte del mes, según cómo le pagan. */
type Vista = 'todo' | 'pendiente' | `p${number}`;
const POR = { mensual: '', quincenal: 'Por quincena', bisemanal: 'Cada dos semanas', semanal: 'Por semana' };

export function Plan() {
  const { mes, linea } = useParams();
  if (!mes || !/^\d{4}-\d{2}$/.test(mes)) return <Presupuestos />;
  return <PlanMes key={`${mes}-${linea}`} mes={mes} linea={Number(linea) || 0} />;
}
function PlanMes({ mes, linea }: { mes: string; linea: number }) {
  const { data, error } = usar<DatosMes>(`/meses/${mes}`);
  const categorias = usar<Categoria[]>('/categorias');
  const cuentas = usar<Cuenta[]>('/cuentas');
  const accion = usarAccion();
  const navegar = useNavigate();
  const [editarMov, setEditarMov] = useState<number | null>(null);
  const [borrarMov, setBorrarMov] = useState<MovimientoPlan | null>(null);
  const [quitar, setQuitar] = useState<Partida | null>(null);
  const [vista, setVista] = useState<Vista>('todo');
  const [registrar, setRegistrar] = useState<Partida | null>(null);
  const [editar, setEditar] = useState<Partida | 'ingreso' | 'gasto' | null>(null);
  const [deshacer, setDeshacer] = useState<Partida | null>(null);
  const [inicial, setInicial] = useState(false);
  const [pdf, setPdf] = useState(false);
  const [confirmar, setConfirmar] = useState<'cerrar' | 'borrar' | null>(null);
  const [crear, setCrear] = useState(false);
  const encabezado = (menu?: ReactNode) => <><Link to="/plan" className="volver no-imprimir"><ChevronLeft size={16} aria-hidden />Todos los presupuestos</Link><Encabezado titulo={`Presupuesto de ${nombreMes(mes)}`}><MesNav mes={mes} ir={(m) => navegar(`/plan/${m}`)} />{data?.existe && <button type="button" className="boton" onClick={() => setPdf(true)}><FileText size={17} aria-hidden />PDF</button>}{menu}</Encabezado></>;
  if (!data) return <>{encabezado()}<Carga error={error} /></>;
  const { resumen: r, cerrado } = data;
  const cat = new Map(categorias.data?.map((c) => [c.id, c]));
  const de = (id: number | null) => (id ? cat.get(id) : null);
  if (!data.existe) return (
    <>{encabezado()}
      <section className="panel"><Vacio titulo={`Falta el presupuesto de ${nombreMes(mes)}`} accion={
        <button type="button" className="boton primario" onClick={() => setCrear(true)}><Plus size={17} aria-hidden />Crear presupuesto</button>}>
        Puede partir de sus gastos fijos, copiar otro mes o empezar en blanco.</Vacio></section>{crear && <NuevoPresupuesto mes={mes} cerrar={() => setCrear(false)} />}</>
  );
  const q = r.periodos.find((p) => vista === `p${p.n}`);
  const enVista = (fecha: string) => vista === 'todo' || (q ? periodoDeFecha(r.periodos, mes, fecha) === q.n : false);
  const sobres = data.partidas.filter((p) => p.sobre && (vista !== 'pendiente' || pendienteDe(p) > 0));
  // De un gasto variable se muestra solo lo que toca en esa parte del mes.
  const enParte = (p: Partida): Partida => (q ? { ...p, planeado: parteDelPlan(p, q.n, r.periodos.length), real: p.real_en[q.n - 1] ?? 0 } : p);
  const visibles = data.partidas.filter((p) => !p.sobre && (vista === 'todo' || (q ? p.periodo === q.n : pendienteDe(p) > 0)));
  const extras = data.movimientos.filter((m) => !m.partida_id && enVista(m.fecha));
  const gastosExtra = extras.filter((m) => m.tipo === 'gasto');
  const x: Contexto = { mes, cerrado, cuenta: (id) => cuentas.data?.find((c) => c.id === id)?.nombre, editarMov: setEditarMov, borrarMov: setBorrarMov, quitar: setQuitar, editar: setEditar, registrar: setRegistrar, deshacer: setDeshacer };
  const fila = (p: Partida, icono?: ReactNode) => <Fila key={p.id} p={p} ver={p.sobre && q ? enParte(p) : undefined} movs={data.movimientos.filter((m) => m.partida_id === p.id && (!p.sobre || !q || enVista(m.fecha)))} x={x} icono={icono} abierta={p.id === linea} />;
  /** Un bloque con sus líneas. Lo que llegó sin estar previsto va al final, marcado como extra. */
  const bloque = (titulo: string, tono: string, lista: Partida[], cuerpo: ReactNode, nota?: string, otros: MovimientoPlan[] = []) => lista.length + otros.length > 0 && (
    <Bloque titulo={titulo} nota={nota} tono={tono} plan={suma(lista, (p) => p.planeado)} real={suma(lista, (p) => p.real) + suma(otros, (m) => m.monto)} falta={suma(lista, pendienteDe)}>{cuerpo}{otros.map((m) => <FilaExtra key={m.id} m={m} x={x} />)}</Bloque>);
  const [ingresos, fijos, deudas, ahorros] = (['ingreso', 'gasto', 'deuda', 'ahorro'] as const).map((tipo) => visibles.filter((p) => p.tipo === tipo)) as [Partida[], Partida[], Partida[], Partida[]];
  const vacio = visibles.length + sobres.length + extras.length === 0;
  // Los totales siguen al filtro: todo el mes, lo que falta o una parte del mes.
  const falta = vista === 'pendiente';
  const { plan, real } = q ?? r;
  const porTipo = (...tipos: Partida['tipo'][]) => suma(r.pendientes.filter((p) => tipos.includes(p.tipo)), (p) => p.monto);
  const queda = q ? q.queda : r.al_cierre;
  const kpi = (titulo: string, real: number, plan: number, tono: 'positivo' | 'negativo' | 'primario', fondo: string) => <div data-tono={fondo}><span className="rot">{titulo}</span><span className="valor"><Dinero v={real} /></span><Barra valor={real} total={plan} tono={tono} /><small>de <Dinero v={plan} /> presupuestados</small></div>;
  return (
    <>
      {encabezado(<details className="menu"><summary className="boton"><Ellipsis size={17} aria-hidden />Opciones</summary><div>
        {!cerrado && <button type="button" onClick={() => setInicial(true)}>Cambiar el saldo inicial</button>}
        {!cerrado && <button type="button" onClick={() => accion.mutate({ ruta: `/meses/${mes}/catalogo`, listo: 'Presupuesto al día' })}>Traer ingresos y gastos nuevos</button>}
        <button type="button" onClick={() => (cerrado ? accion.mutate({ ruta: `/meses/${mes}`, metodo: 'PATCH', cuerpo: { cerrado: false }, listo: 'Mes abierto' }) : setConfirmar('cerrar'))}>{cerrado ? 'Volver a abrir el mes' : 'Cerrar el mes'}</button>
        <button type="button" className="texto-peligro" onClick={() => setConfirmar('borrar')}>Borrar el presupuesto</button></div></details>)}
      {cerrado && <div className="tira"><Lock size={18} aria-hidden /><span><b>{nombreMes(mes)} está cerrado.</b> Se muestra el resultado real y no se puede cambiar.</span><button type="button" className="boton chico" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: `/meses/${mes}`, metodo: 'PATCH', cuerpo: { cerrado: false }, listo: 'Mes abierto' })}>Volver a abrirlo</button><Link className="boton chico" to={`/plan/${sumarMeses(mes, 1)}`}>Ir a {nombreMes(sumarMeses(mes, 1), false)}</Link></div>}
      <div className="barra-filtros">
        <Pestanas<Vista> etiqueta="Mostrar" valor={vista} cambiar={setVista} opciones={[['todo', 'Todo'], ['pendiente', 'Pendiente'], ...(r.periodos.length > 1 ? r.periodos.map((p): [Vista, string] => [`p${p.n}`, p.nombre]) : [])]} />
        {!cerrado && <div className="acciones"><button type="button" className="boton" onClick={() => setEditar('ingreso')}><Plus size={16} aria-hidden />Agregar ingreso</button><button type="button" className="boton" onClick={() => setEditar('gasto')}><Plus size={16} aria-hidden />Agregar gasto</button></div>}
      </div>
      <div className="kpis" data-impar>
        <div data-tono="heroe"><span className="rot">{q ? `${q.nombre}: ${queda >= 0 ? 'le quedan' : 'le faltan'}` : cerrado ? 'Cerró el mes con' : queda >= 0 ? 'Le quedarán al cierre' : 'Le faltarán al cierre'}</span><span className="valor"><Dinero v={cerrado && !q ? queda : Math.abs(queda)} tono={queda < 0 ? 'negativo' : undefined} /></span><small>{q ? <>Al {fechaCorta(finDe(mes, q))}, con lo que traía: <Dinero v={q.acumulado} /></> : falta ? <>Hoy tiene <Dinero v={r.en_mano} /></> : <>Lo presupuestado era <Dinero v={r.inicial + r.plan.resultado} /></>}</small></div>
        {kpi(falta ? 'Falta recibir' : 'Ingresos', falta ? porTipo('ingreso') : real.ingresos, plan.ingresos, 'positivo', 'entra')}
        {kpi(falta ? 'Falta pagar' : 'Gastos', falta ? porTipo('gasto', 'deuda') : real.gastos, plan.gastos, !falta && real.gastos > plan.gastos ? 'negativo' : 'primario', 'sale')}
        {kpi(falta ? 'Falta ahorrar' : 'Ahorros', falta ? porTipo('ahorro') : real.ahorros, plan.ahorros, 'primario', 'ahorro')}
      </div>
      {vacio && <section className="panel"><Vacio titulo={vista === 'pendiente' ? 'No queda nada pendiente' : 'Todavía no hay líneas aquí'}>{vista === 'todo' && !cerrado ? 'Agregue sus ingresos y gastos con los botones de arriba.' : undefined}</Vacio></section>}
      {bloque('Ingresos', 'entra', ingresos, ingresos.map((p) => fila(p)), undefined, extras.filter((m) => m.tipo === 'ingreso'))}
      {bloque('Gastos fijos', 'sale', fijos, porCategoria(fijos, (p) => p.planeado).map(([id, l]) => <Tipo key={id ?? 0} c={de(id)} total={suma(l, (p) => p.planeado)}>{l.map((p) => fila(p))}</Tipo>))}
      {bloque('Gastos del día a día', 'info', sobres.map(enParte), sobres.map((p) => fila(p, <IconoCategoria c={de(p.categoria_id)} />)), q ? `Lo que toca del ${q.desde} al ${q.hasta}, repartiendo parejo el límite del mes` : 'Se suman solos con cada compra')}
      {gastosExtra.length > 0 && <Bloque titulo="Gastos extra" nota="No estaban en el presupuesto" tono="extra" plan={null} real={suma(gastosExtra, (m) => m.monto)}>{porCategoria(gastosExtra, (m) => m.monto).map(([id, l]) => <Tipo key={id ?? 0} c={de(id)} total={suma(l, (m) => m.monto)} extra>{l.map((m) => <FilaExtra key={m.id} m={m} x={x} />)}</Tipo>)}</Bloque>}
      {bloque('Deudas', 'sale', deudas, deudas.map((p) => fila(p)))}
      {bloque('Ahorros', 'ahorro', ahorros, ahorros.map((p) => fila(p)), undefined, extras.filter((m) => m.tipo === 'ahorro'))}
      <div className={r.periodos.length > 1 ? 'dos' : undefined}>
        <section className="panel"><div className="panel-alto"><h2>Dinero disponible día por día</h2><span className="suave">Punteado: lo previsto</span></div><Cauce mes={mes} resumen={r} alto={218} /></section>
        {r.periodos.length > 1 && <section className="panel"><h2>{POR[data.forma]}</h2><div className="quincenas">{r.periodos.map((q) => (
          <div key={q.n} className="quincena"><div><b>{q.nombre} <small>del {q.desde} al {q.hasta}</small></b><b className={q.queda < 0 ? 'negativo' : 'positivo'}>{q.queda < 0 ? 'Falta ' : 'Queda '}<Dinero v={Math.abs(q.queda)} /></b></div><div><span>Entra</span><Dinero v={q.entra} /></div><div><span>Sale</span><Dinero v={q.sale} /></div></div>
        ))}</div></section>}
      </div>
      {borrarMov && <BorrarMovimiento m={borrarMov} linea={data.partidas.find((p) => p.id === borrarMov.partida_id)} cerrar={() => setBorrarMov(null)} />}
      {quitar && <QuitarLinea p={quitar} cerrar={() => setQuitar(null)} />}
      {editarMov && <EditarMovimiento id={editarMov} cerrar={() => setEditarMov(null)} />}
      {pdf && <PdfMes d={data} cerrar={() => setPdf(false)} />}
      {inicial && <EditorInicial mes={mes} actual={r.inicial} cerrar={() => setInicial(false)} />}
      {registrar && <RegistrarPartida p={registrar} mes={mes} cerrar={() => setRegistrar(null)} />}
      {editar && <EditorPartida p={typeof editar === 'string' ? undefined : editar} tipo={typeof editar === 'string' ? editar : 'gasto'} dividida={typeof editar !== 'string' && data.partidas.some((p) => p.id !== editar.id && p.tipo === editar.tipo && p.nombre === editar.nombre)} mes={mes} cerrar={() => setEditar(null)} />}
      {deshacer && <Confirmar titulo="Deshacer registro" boton="Deshacer" cerrar={() => setDeshacer(null)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/partidas/${deshacer.id}/registro`, metodo: 'DELETE', listo: 'Registro deshecho' }, { onSuccess: () => setDeshacer(null) })}><p>“{deshacer.nombre}” volverá a quedar pendiente y se borrará lo que registró desde el presupuesto.</p></Confirmar>}
      {confirmar === 'cerrar' && <Confirmar titulo="Cerrar el mes" boton="Cerrar el mes" cerrar={() => setConfirmar(null)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/meses/${mes}`, metodo: 'PATCH', cuerpo: { cerrado: true }, listo: 'Mes cerrado' }, { onSuccess: () => setConfirmar(null) })}><p>El resultado mostrará solo lo que de verdad entró y salió. {r.pendientes.length > 0 && `Hay ${r.pendientes.length} pendientes que dejarán de contar.`} Puede volver a abrirlo cuando quiera.</p></Confirmar>}
      {confirmar === 'borrar' && <Confirmar titulo="Borrar el presupuesto" boton="Borrar" cerrar={() => setConfirmar(null)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/meses/${mes}`, metodo: 'DELETE', listo: 'Presupuesto borrado' }, { onSuccess: () => setConfirmar(null) })}><p>Se borra el presupuesto de {nombreMes(mes)}. Los pagos e ingresos ya registrados se conservan como movimientos y, si lo crea de nuevo, vuelven a la línea que se llame igual.</p></Confirmar>}
    </>
  );
}

interface MesLista { mes: string; cerrado: boolean; plan: ResumenMes['plan']; real: ResumenMes['real']; al_cierre: number }

/** Entrada del módulo: todos los presupuestos que existen. De aquí se abre el que se quiera ver. */
function Presupuestos() {
  const { data, error } = usar<MesLista[]>('/meses');
  const [crear, setCrear] = useState(false);
  if (!data) return <Carga error={error} />;
  const actual = hoy().slice(0, 7);
  const este = data.filter((m) => m.mes === actual);
  const proximos = data.filter((m) => m.mes > actual).reverse();
  const anteriores = data.filter((m) => m.mes < actual);
  let libre = actual;
  while (data.some((m) => m.mes === libre)) libre = sumarMeses(libre, 1);
  const tarjeta = (m: MesLista) => {
    const futuro = m.mes > actual && m.real.ingresos + m.real.gastos === 0;
    const linea = (t: string, plan: number, real: number, tono?: 'positivo' | 'negativo') => (
      <div className="medida"><div><span>{t}</span><span><Dinero v={futuro ? plan : real} />{!futuro && <small> de <Dinero v={plan} /></small>}</span></div>{!futuro && <Barra valor={real} total={plan} tono={tono ?? 'primario'} />}</div>);
    return (
      <Link key={m.mes} to={`/plan/${m.mes}`} className="panel tarjeta-mes" data-actual={m.mes === actual || undefined}>
        <div className="panel-alto"><h2>{nombreMes(m.mes)}</h2><span className="estado" data-estado={m.cerrado ? 'hecho' : 'pendiente'}>{m.cerrado ? 'Cerrado' : 'Abierto'}</span></div>
        <div><p className="cifra media"><Dinero v={m.al_cierre} tono={m.al_cierre < 0 ? 'negativo' : undefined} /></p><small>{m.cerrado ? 'Cerró con' : 'Previsto al cierre'}</small></div>
        {linea(futuro ? 'Entrará' : 'Entró', m.plan.ingresos, m.real.ingresos, 'positivo')}
        {linea(futuro ? 'Gastos previstos' : 'Gastó', m.plan.gastos, m.real.gastos, m.real.gastos > m.plan.gastos ? 'negativo' : undefined)}
      </Link>);
  };
  const grupo = (titulo: string, lista: MesLista[]) => lista.length > 0 && <section className="grupo-meses"><div className="seccion-alto"><h2>{titulo}</h2><span className="suave">{lista.length}</span></div><div className="rejilla">{lista.map(tarjeta)}</div></section>;
  return (
    <>
      <Encabezado titulo="Presupuestos" bajada={data.length > 0 ? 'Abra el mes que quiera ver o cambiar.' : undefined}><button type="button" className="boton primario" onClick={() => setCrear(true)}><Plus size={17} aria-hidden />Nuevo presupuesto</button></Encabezado>
      {data.length === 0 && <section className="panel"><Vacio titulo="Todavía no tiene presupuestos" accion={<button type="button" className="boton primario" onClick={() => setCrear(true)}>Crear el primero</button>}>Escoja un mes y Caudal trae sus ingresos y gastos fijos.</Vacio></section>}
      {grupo('Este mes', este)}{grupo('Próximos', proximos)}{grupo('Anteriores', anteriores)}
      {crear && <NuevoPresupuesto mes={libre} cerrar={() => setCrear(false)} />}
    </>
  );
}
