import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Check, ChevronLeft, Ellipsis, FileText, Lock, Pencil, Plus, ShoppingBasket, Undo2 } from 'lucide-react';
import { formatoDinero } from '../../../shared/dinero.ts';
import { diaDe, diasDelMes, fechaEnMes, hoy, nombreMes, sumarMeses } from '../../../shared/fechas.ts';
import { estadoPartida, pendienteDe, type EstadoPartida, type Partida, type ResumenMes } from '../../../shared/presupuesto.ts';
import { usar, usarAccion } from '../api.ts';
import type { Categoria, Cuenta, Estado } from '../tipos.ts';
import { CompartirPdf } from '../ui/compartir-pdf.tsx';
import { Barra, CampoMonto, Carga, Confirmar, diaMandaQuincena, Dinero, Encabezado, formasDePago, Formulario, IconoCategoria, MesNav, opcionesCategoria, Pestanas, QUINCENAS, Vacio, Ventana } from '../ui/base.tsx';
import { Cauce } from '../ui/graficos.tsx';
import { TablaMovimientos, type Pagina } from './movimientos.tsx';

export interface DatosMes {
  mes: string; existe: boolean; cerrado: boolean; nota: string; partidas: Partida[]; resumen: ResumenMes;
  fuera_de_plan: { categoria_id: number | null; monto: number; cantidad: number }[];
}
const VERBO = { ingreso: 'Recibir', gasto: 'Pagar', deuda: 'Pagar', ahorro: 'Ahorrar' } as const;
const HECHO = { ingreso: 'Recibido', gasto: 'Pagado', deuda: 'Pagado', ahorro: 'Ahorrado' } as const;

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

export function EditorPartida({ p, mes, tipo, cerrar }: { p?: Partida; mes: string; tipo: 'ingreso' | 'gasto'; cerrar: () => void }) {
  const categorias = usar<Categoria[]>('/categorias');
  const accion = usarAccion();
  const conCategoria = p ? p.tipo === 'gasto' : tipo === 'gasto';
  const [borrar, setBorrar] = useState(false);
  if (borrar && p) return <Confirmar titulo="Quitar del presupuesto" boton="Quitar" cerrar={() => setBorrar(false)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/partidas/${p.id}`, metodo: 'DELETE', listo: 'Línea quitada' }, { onSuccess: cerrar })}><p>“{p.nombre}” saldrá del presupuesto de este mes. {p.registros > 0 ? 'Lo que ya registró se conserva como movimiento sin presupuesto.' : 'El catálogo no cambia.'}</p></Confirmar>;
  return (
    <Ventana titulo={p ? 'Ajustar línea del presupuesto' : tipo === 'ingreso' ? 'Agregar ingreso' : 'Agregar gasto'} cerrar={cerrar}>
      <Formulario boton="Guardar" cerrar={cerrar} ocupado={accion.isPending} alCambiar={diaMandaQuincena} borrar={p ? () => setBorrar(true) : undefined}
        inicial={{ nombre: '', categoria_id: null, sobre: false, planeado: 0, quincena: 1, dia: 1, repetir: false, ...p }}
        campos={[
          { n: 'planeado', e: 'Monto', t: 'monto', grande: true }, { n: 'nombre', e: 'Nombre', t: 'texto' },
          { n: 'categoria_id', e: 'Categoría', t: 'lista', opcional: true, op: opcionesCategoria(categorias.data, p?.categoria_id), si: () => conCategoria },
          { n: 'sobre', e: 'Es un gasto variable', t: 'si', ayuda: 'Las compras de esta categoría se suman solas, como en el súper o la gasolina.', si: () => conCategoria },
          { n: 'dia', e: 'Día', t: 'dia', media: true, si: (v) => !v.sobre }, { n: 'quincena', e: 'Quincena', t: 'segmento', media: true, op: QUINCENAS, si: (v) => !v.sobre },
          { n: 'repetir', e: 'Repetir todos los meses', t: 'si', ayuda: 'Se agrega también a sus ingresos y gastos fijos, y saldrá en los presupuestos nuevos.', si: () => !p },
        ]}
        guardar={(v) => {
          const cuerpo = { nombre: v.nombre, categoria_id: v.categoria_id, sobre: Boolean(v.sobre), planeado: v.planeado, quincena: v.quincena, dia: v.dia, ...(p ? {} : { tipo, repetir: Boolean(v.repetir) }) };
          accion.mutate({ ruta: p ? `/partidas/${p.id}` : `/meses/${mes}/partidas`, metodo: p ? 'PUT' : 'POST', cuerpo, listo: 'Presupuesto actualizado' }, { onSuccess: cerrar });
        }} />
    </Ventana>
  );
}

/** Ahorros y deudas ya tienen su página; las demás líneas, la suya dentro del mes. */
const rutaDe = (p: Partida, mes: string) => (p.tipo === 'ahorro' && p.ref_id ? `/ahorros/${p.ref_id}` : p.tipo === 'deuda' && p.ref_id ? `/deudas/${p.ref_id}` : `/plan/${mes}/${p.id}`);

function Linea({ mes, id }: { mes: string; id: number }) {
  const { data, error } = usar<DatosMes>(`/meses/${mes}`);
  const categorias = usar<Categoria[]>('/categorias');
  const p = data?.partidas.find((x) => x.id === id);
  const movs = usar<Pagina>(`/movimientos?partida=${id}`, Boolean(p));
  const accion = usarAccion();
  const [abrir, setAbrir] = useState<'registrar' | 'editar' | 'deshacer' | null>(null);
  const navegar = useNavigate();
  const volver = <Link to={`/plan/${mes}`} className="volver"><ChevronLeft size={16} aria-hidden />Presupuesto de {nombreMes(mes, false)}</Link>;
  if (!data) return <Carga error={error} />;
  if (!p) return <>{volver}<section className="panel"><Vacio titulo="Esta línea ya no está en el presupuesto" /></section></>;
  const c = categorias.data?.find((x) => x.id === p.categoria_id);
  const falta = pendienteDe(p);
  const pasado = p.tipo !== 'ingreso' && p.real > p.planeado;
  return (
    <>
      {volver}
      <Encabezado titulo={p.nombre} antes={p.tipo === 'gasto' && <IconoCategoria c={c} />} bajada={`${p.tipo === 'ingreso' ? 'Ingreso' : p.sobre ? 'Gasto del día a día' : 'Gasto fijo'}, ${nombreMes(mes)}`}>
        {!data.cerrado && <><button type="button" className="boton" onClick={() => setAbrir('editar')}><Pencil size={15} aria-hidden />Editar</button>
          {p.sobre ? <Link className="boton primario" to={`/listas?nueva=${p.id}`}><ShoppingBasket size={16} aria-hidden />Hacer lista de compras</Link> : falta > 0 ? <button type="button" className="boton primario" onClick={() => setAbrir('registrar')}>{VERBO[p.tipo]}</button> : p.registros > 0 && <button type="button" className="boton" onClick={() => setAbrir('deshacer')}><Undo2 size={16} aria-hidden />Deshacer</button>}</>}
      </Encabezado>
      <div className="kpis">
        <div data-tono="info"><span className="rot">Presupuestado</span><span className="valor"><Dinero v={p.planeado} /></span><small>{p.sobre ? 'Para todo el mes' : `Día ${p.dia}`}</small></div>
        <div data-tono={p.tipo === 'ingreso' ? 'entra' : 'sale'}><span className="rot">{p.tipo === 'ingreso' ? 'Recibido' : 'Gastado'}</span><span className="valor"><Dinero v={p.real} /></span><Barra valor={p.real} total={p.planeado} tono={pasado ? 'negativo' : 'primario'} color={pasado ? undefined : c?.color} /><small>{p.registros} {p.registros === 1 ? 'registro' : 'registros'}</small></div>
        <div data-tono="heroe"><span className="rot">{pasado ? 'Se pasó por' : p.sobre ? 'Le queda por gastar' : 'Falta'}</span><span className="valor"><Dinero v={pasado ? p.real - p.planeado : falta} /></span><small>{p.sobre ? '' : HECHO[p.tipo] && falta === 0 && p.registros > 0 ? HECHO[p.tipo] : ''}</small></div>
      </div>
      <div className="seccion-alto"><h2>{p.sobre ? 'Compras de este mes' : 'Lo registrado'}</h2>{movs.data && movs.data.paginas > 1 && p.sobre && <Link className="suave" to={`/movimientos?plan=${mes}&categoria=${p.categoria_id}`}>Ver las {movs.data.cantidad}</Link>}</div>
      <section className="panel tablero">{movs.data ? <TablaMovimientos filas={movs.data.filas} vacio="Todavía no hay nada registrado" /> : <Carga error={movs.error} />}</section>
      {abrir === 'registrar' && <RegistrarPartida p={p} mes={mes} cerrar={() => setAbrir(null)} />}
      {abrir === 'editar' && <EditorPartida p={p} tipo="gasto" mes={mes} cerrar={() => setAbrir(null)} />}
      {abrir === 'deshacer' && <Confirmar titulo="Deshacer registro" boton="Deshacer" cerrar={() => setAbrir(null)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/partidas/${p.id}/registro`, metodo: 'DELETE', listo: 'Registro deshecho' }, { onSuccess: () => navegar(`/plan/${mes}`) })}><p>“{p.nombre}” volverá a quedar pendiente.</p></Confirmar>}
    </>
  );
}

function Estado({ p, mes }: { p: Partida; mes: string }) {
  const e: EstadoPartida = estadoPartida(p, mes, hoy());
  const texto = { hecho: HECHO[p.tipo], parcial: 'En parte', atrasado: `Atrasado, día ${p.dia}`, excedido: 'De más', pendiente: `Día ${p.dia}` }[e];
  return <span className="estado" data-estado={e}>{e === 'hecho' && <Check size={13} aria-hidden />}{texto}</span>;
}
const cuerpoDe = (p: Partida, cambios: Partial<Partida> = {}) => { const { nombre, categoria_id, sobre, planeado, quincena, dia } = { ...p, ...cambios }; return { nombre, categoria_id, sobre, planeado, quincena, dia }; };

/** El monto del presupuesto se cambia ahí mismo, sin abrir una ventana. */
function MontoEditable({ p, fijo }: { p: Partida; fijo: boolean }) {
  const accion = usarAccion();
  const [editando, setEditando] = useState(false);
  const [monto, setMonto] = useState(p.planeado);
  if (!editando) return <button type="button" className="editable" disabled={fijo} title={fijo ? undefined : 'Cambiar el monto'} aria-label={`Presupuesto de ${p.nombre}: ${formatoDinero(p.planeado)}`} onClick={() => { setMonto(p.planeado); setEditando(true); }}><Dinero v={p.planeado} /></button>;
  const guardar = () => { setEditando(false); if (monto !== p.planeado) accion.mutate({ ruta: `/partidas/${p.id}`, metodo: 'PUT', cuerpo: cuerpoDe(p, { planeado: monto }), listo: `${p.nombre}: ${formatoDinero(monto)} este mes` }); };
  return <form ref={(f) => { const i = f?.querySelector('input'); if (i && document.activeElement !== i) i.focus(); }} onSubmit={(e) => { e.preventDefault(); guardar(); }} onBlur={guardar} onKeyDown={(e) => { if (e.key === 'Escape') { setMonto(p.planeado); setEditando(false); } }}><CampoMonto valor={monto} cambiar={setMonto} /></form>;
}

/** Gasto variable: cuánto queda y a cuánto sale por día. */
function Sobre({ p, mes, c, fijo, editar }: { p: Partida; mes: string; c?: Categoria | null; fijo: boolean; editar: () => void }) {
  const queda = p.planeado - p.real;
  const enCurso = hoy().startsWith(mes);
  const dias = diasDelMes(mes) - diaDe(hoy()) + 1;
  const ritmo = enCurso && p.planeado > 0 && p.real / p.planeado > diaDe(hoy()) / diasDelMes(mes) + 0.1;
  return (
    <article className="sobre">
      <div className="sobre-alto"><IconoCategoria c={c} /><Link className="crece sin-estilo" to={rutaDe(p, mes)}><b>{p.nombre}</b></Link>{!fijo && <button type="button" className="icono" onClick={editar} aria-label={`Editar ${p.nombre}`}><Pencil size={15} /></button>}</div>
      <p className={`queda ${queda < 0 ? 'negativo' : ''}`}><Dinero v={Math.abs(queda)} /> <small>{queda < 0 ? 'de más' : 'por gastar'}</small></p>
      <Barra valor={p.real} total={p.planeado} tono={queda < 0 ? 'negativo' : 'primario'} color={queda < 0 ? undefined : c?.color} />
      <div className="sobre-pie"><span><Dinero v={p.real} /> de <Dinero v={p.planeado} /></span><Link to={`/movimientos?plan=${mes}&categoria=${p.categoria_id}`}>{p.registros} {p.registros === 1 ? 'compra' : 'compras'}</Link></div>
      {enCurso && !fijo && queda > 0 && <small>{ritmo ? 'Va más rápido que el mes. ' : ''}Alcanza para <Dinero v={Math.floor(queda / dias / 100) * 100} /> por día.</small>}
      {!fijo && <Link className="boton chico" to={`/listas?nueva=${p.id}`}><ShoppingBasket size={15} aria-hidden />Hacer lista de compras</Link>}
    </article>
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
          <div className="campo"><label htmlFor="np-mes">Mes</label><input id="np-mes" type="month" required value={mes} onChange={(e) => { setMes(e.target.value); if (e.target.value) setOrigen(sumarMeses(e.target.value, -1)); }} /></div>
          {existe && <div className="nota-aviso"><b>{nombreMes(mes)} ya tiene presupuesto{cerrado ? ' y está cerrado' : ''}.</b> {cerrado ? 'Ábralo y vuelva a habilitarlo si quiere cambiarlo.' : 'Puede abrirlo y ajustarlo, o empezarlo de nuevo con lo que escoja aquí. Los pagos ya registrados se conservan como movimientos, pero dejan de estar ligados a sus líneas.'}</div>}
          <fieldset className="opciones"><legend className="rotulo">Empezar con</legend>
            {opcion('fijos', 'Mis ingresos y gastos fijos', 'Trae lo que se repite cada mes, sus ahorros y las cuotas de deudas.')}
            {opcion('copiar', 'Una copia de otro mes', 'Las mismas líneas y montos, sin lo pagado.')}
            {base === 'copiar' && <input type="month" required aria-label="Mes que quiere copiar" value={origen} onChange={(e) => setOrigen(e.target.value)} />}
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

type Vista = 'todo' | 'pendiente' | 'q1' | 'q2';

export function Plan() {
  const { mes, linea } = useParams();
  if (!mes || !/^\d{4}-\d{2}$/.test(mes)) return <Presupuestos />;
  if (linea) return <Linea key={linea} mes={mes} id={Number(linea)} />;
  return <PlanMes key={mes} mes={mes} />;
}
function PlanMes({ mes }: { mes: string }) {
  const { data, error } = usar<DatosMes>(`/meses/${mes}`);
  const categorias = usar<Categoria[]>('/categorias');
  const accion = usarAccion();
  const navegar = useNavigate();
  const [vista, setVista] = useState<Vista>('todo');
  const [registrar, setRegistrar] = useState<Partida | null>(null);
  const [editar, setEditar] = useState<Partida | 'ingreso' | 'gasto' | null>(null);
  const [deshacer, setDeshacer] = useState<Partida | null>(null);
  const [inicial, setInicial] = useState(false);
  const [pdf, setPdf] = useState(false);
  const [confirmar, setConfirmar] = useState<'cerrar' | 'borrar' | null>(null);
  const [crear, setCrear] = useState<string | null>(null);
  const encabezado = (menu?: ReactNode) => <><Link to="/plan" className="volver no-imprimir"><ChevronLeft size={16} aria-hidden />Todos los presupuestos</Link><Encabezado titulo={`Presupuesto de ${nombreMes(mes)}`}><MesNav mes={mes} ir={(m) => navegar(`/plan/${m}`)} /><button type="button" className="boton primario" onClick={() => setCrear(data && !data.existe ? mes : sumarMeses(mes, 1))}><Plus size={17} aria-hidden />Nuevo</button>{data?.existe && <button type="button" className="boton" onClick={() => setPdf(true)}><FileText size={17} aria-hidden />PDF</button>}{menu}{crear && <NuevoPresupuesto mes={crear} cerrar={() => setCrear(null)} />}</Encabezado></>;
  if (!data) return <>{encabezado()}<Carga error={error} /></>;
  const { resumen: r, cerrado } = data;
  const cat = new Map(categorias.data?.map((c) => [c.id, c]));
  const de = (id: number | null) => (id ? cat.get(id) : null);
  if (!data.existe) return (
    <>{encabezado()}
      <section className="panel"><Vacio titulo={`Falta el presupuesto de ${nombreMes(mes)}`} accion={
        <button type="button" className="boton primario" onClick={() => setCrear(mes)}><Plus size={17} aria-hidden />Crear presupuesto</button>}>
        Puede partir de sus gastos fijos, copiar otro mes o empezar en blanco.</Vacio></section></>
  );
  const sobres = data.partidas.filter((p) => p.sobre && (vista !== 'pendiente' || pendienteDe(p) > 0));
  const visibles = data.partidas.filter((p) => !p.sobre && (vista === 'todo' || (vista === 'pendiente' ? pendienteDe(p) > 0 : p.quincena === (vista === 'q1' ? 1 : 2))));
  const grupos = ([['Ingresos', 'ingreso'], ['Gastos fijos', 'gasto'], ['Deudas', 'deuda'], ['Ahorros', 'ahorro']] as const).map(([t, tipo]) => [t, visibles.filter((p) => p.tipo === tipo)] as const).filter(([, l]) => l.length);
  const kpi = (titulo: string, real: number, plan: number, tono: 'positivo' | 'negativo' | 'primario', fondo: string) => <div data-tono={fondo}><span className="rot">{titulo}</span><span className="valor"><Dinero v={real} /></span><Barra valor={real} total={plan} tono={tono} /><small>de <Dinero v={plan} /> presupuestados</small></div>;
  return (
    <>
      {encabezado(<details className="menu"><summary className="icono" aria-label="Más acciones"><Ellipsis size={19} /></summary><div>
        {!cerrado && <button type="button" onClick={() => setInicial(true)}>Cambiar el saldo inicial</button>}
        {!cerrado && <button type="button" onClick={() => accion.mutate({ ruta: `/meses/${mes}/catalogo`, listo: 'Presupuesto al día' })}>Traer ingresos y gastos nuevos</button>}
        <button type="button" onClick={() => (cerrado ? accion.mutate({ ruta: `/meses/${mes}`, metodo: 'PATCH', cuerpo: { cerrado: false }, listo: 'Mes abierto' }) : setConfirmar('cerrar'))}>{cerrado ? 'Volver a abrir el mes' : 'Cerrar el mes'}</button>
        <button type="button" className="texto-peligro" onClick={() => setConfirmar('borrar')}>Borrar el presupuesto</button></div></details>)}
      {cerrado && <div className="tira"><Lock size={18} aria-hidden /><span><b>{nombreMes(mes)} está cerrado.</b> Se muestra el resultado real y no se puede cambiar.</span><button type="button" className="boton chico" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: `/meses/${mes}`, metodo: 'PATCH', cuerpo: { cerrado: false }, listo: 'Mes abierto' })}>Volver a abrirlo</button><Link className="boton chico" to={`/plan/${sumarMeses(mes, 1)}`}>Ir a {nombreMes(sumarMeses(mes, 1), false)}</Link></div>}
      <div className="kpis" data-impar>
        <div data-tono="heroe"><span className="rot">{cerrado ? 'Cerró el mes con' : r.al_cierre >= 0 ? 'Le quedarán al cierre' : 'Le faltarán al cierre'}</span><span className="valor"><Dinero v={cerrado ? r.al_cierre : Math.abs(r.al_cierre)} tono={r.al_cierre < 0 ? 'negativo' : undefined} /></span><small>Lo presupuestado era <Dinero v={r.inicial + r.plan.resultado} /></small></div>
        {kpi('Ingresos', r.real.ingresos, r.plan.ingresos, 'positivo', 'entra')}
        {kpi('Gastos', r.real.gastos, r.plan.gastos, r.real.gastos > r.plan.gastos ? 'negativo' : 'primario', 'sale')}
        {kpi('Ahorros', r.real.ahorros, r.plan.ahorros, 'primario', 'ahorro')}
      </div>
      <div className="dos">
        <section className="panel"><div className="panel-alto"><h2>Dinero disponible día por día</h2><span className="suave">Punteado: lo previsto</span></div><Cauce mes={mes} resumen={r} alto={218} /></section>
        <section className="panel"><h2>Por quincena</h2><div className="quincenas">{r.quincenas.map((q, i) => (
          <div key={i} className="quincena"><div><b>{i ? 'II' : 'I'} quincena</b><b className={q.queda < 0 ? 'negativo' : 'positivo'}>{q.queda < 0 ? 'Falta ' : 'Queda '}<Dinero v={Math.abs(q.queda)} /></b></div><div><span>Entra</span><Dinero v={q.entra} /></div><div><span>Sale</span><Dinero v={q.sale} /></div></div>
        ))}</div></section>
      </div>
      <div className="barra-filtros">
        <Pestanas etiqueta="Mostrar" valor={vista} cambiar={setVista} opciones={[['todo', 'Todo'], ['pendiente', 'Pendiente'], ['q1', 'I quincena'], ['q2', 'II quincena']]} />
        {!cerrado && <div className="acciones"><button type="button" className="boton" onClick={() => setEditar('ingreso')}><Plus size={16} aria-hidden />Agregar ingreso</button><button type="button" className="boton" onClick={() => setEditar('gasto')}><Plus size={16} aria-hidden />Agregar gasto</button></div>}
      </div>
      {sobres.length > 0 && <><div className="seccion-alto"><h2>Gastos del día a día</h2><span className="suave">Se suman solos con cada compra</span></div><div className="sobres">{sobres.map((p) => <Sobre key={p.id} p={p} mes={mes} c={de(p.categoria_id)} fijo={cerrado} editar={() => setEditar(p)} />)}</div></>}
      <section className="panel tablero">
        <div className="lin-cab" aria-hidden><span>Concepto</span><span>Estado</span><span>Presupuesto</span><span>Real</span><span>Falta</span><span /></div>
        {grupos.length === 0 && <Vacio titulo={vista === 'pendiente' ? 'No queda nada pendiente' : 'Todavía no hay líneas aquí'}>{vista === 'todo' && !cerrado ? 'Agregue sus ingresos y gastos con los botones de arriba.' : undefined}</Vacio>}
        {grupos.map(([titulo, lista]) => (
          <section key={titulo} aria-label={titulo}>
            <div className="lin lin-grupo"><h2 className="lin-que">{titulo}</h2><span className="lin-estado" /><span className="lin-plan num suave"><Dinero v={lista.reduce((t, p) => t + p.planeado, 0)} /></span><span className="lin-real num"><Dinero v={lista.reduce((t, p) => t + p.real, 0)} /></span><span className="lin-dif num suave"><Dinero v={lista.reduce((t, p) => t + pendienteDe(p), 0)} /></span><span className="lin-accion" /></div>
            {lista.map((p) => {
              const editable = !cerrado && (p.tipo === 'ingreso' || p.tipo === 'gasto');
              const hecho = p.registros > 0 && pendienteDe(p) === 0;
              return (
                <div key={p.id} className="lin" data-hecho={hecho || undefined}>
                  <Link className="lin-que sin-estilo" to={rutaDe(p, mes)}>{p.tipo === 'gasto' && <IconoCategoria c={de(p.categoria_id)} />}<b>{p.nombre}</b></Link>
                  <span className="lin-estado"><Estado p={p} mes={mes} /></span>
                  <span className="lin-plan num"><span className="rot-movil">de </span><MontoEditable p={p} fijo={!editable} /></span>
                  <span className="lin-real num"><Dinero v={p.real} tono={p.tipo !== 'ingreso' && p.real > p.planeado ? 'negativo' : undefined} /></span>
                  <span className="lin-dif num suave">{pendienteDe(p) > 0 ? <Dinero v={pendienteDe(p)} /> : ''}</span>
                  <span className="lin-accion">{cerrado ? null : hecho ? <button type="button" className="icono" onClick={() => setDeshacer(p)} aria-label={`Deshacer ${p.nombre}`} title="Deshacer"><Undo2 size={16} /></button> : <button type="button" className="boton chico" onClick={() => setRegistrar(p)}>{VERBO[p.tipo]}</button>}</span>
                </div>
              );
            })}
          </section>
        ))}
      </section>
      {data.fuera_de_plan.length > 0 && vista === 'todo' && (
        <section className="panel"><div className="panel-alto"><h2>Gastos extra</h2><b><Dinero v={r.extra} /></b></div>
          <ul className="lista">{data.fuera_de_plan.map((f) => (
            <li key={f.categoria_id ?? 0}><IconoCategoria c={de(f.categoria_id)} /><span className="crece"><b>{de(f.categoria_id)?.nombre ?? 'Sin categoría'}</b><small>{f.cantidad} {f.cantidad === 1 ? 'gasto' : 'gastos'}</small></span><Dinero v={f.monto} /><Link className="boton chico" to={`/movimientos?plan=${mes}&categoria=${f.categoria_id ?? 'sin'}`}>Ver</Link></li>))}</ul></section>
      )}
      {pdf && <PdfMes d={data} cerrar={() => setPdf(false)} />}
      {inicial && <EditorInicial mes={mes} actual={r.inicial} cerrar={() => setInicial(false)} />}
      {registrar && <RegistrarPartida p={registrar} mes={mes} cerrar={() => setRegistrar(null)} />}
      {editar && <EditorPartida p={typeof editar === 'string' ? undefined : editar} tipo={typeof editar === 'string' ? editar : 'gasto'} mes={mes} cerrar={() => setEditar(null)} />}
      {deshacer && <Confirmar titulo="Deshacer registro" boton="Deshacer" cerrar={() => setDeshacer(null)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/partidas/${deshacer.id}/registro`, metodo: 'DELETE', listo: 'Registro deshecho' }, { onSuccess: () => setDeshacer(null) })}><p>“{deshacer.nombre}” volverá a quedar pendiente y se borrará lo que registró desde el presupuesto.</p></Confirmar>}
      {confirmar === 'cerrar' && <Confirmar titulo="Cerrar el mes" boton="Cerrar el mes" cerrar={() => setConfirmar(null)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/meses/${mes}`, metodo: 'PATCH', cuerpo: { cerrado: true }, listo: 'Mes cerrado' }, { onSuccess: () => setConfirmar(null) })}><p>El resultado mostrará solo lo que de verdad entró y salió. {r.pendientes.length > 0 && `Hay ${r.pendientes.length} pendientes que dejarán de contar.`} Puede volver a abrirlo cuando quiera.</p></Confirmar>}
      {confirmar === 'borrar' && <Confirmar titulo="Borrar el presupuesto" boton="Borrar" cerrar={() => setConfirmar(null)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/meses/${mes}`, metodo: 'DELETE', listo: 'Presupuesto borrado' }, { onSuccess: () => setConfirmar(null) })}><p>Se borra el presupuesto de {nombreMes(mes)}. Los pagos e ingresos ya registrados se conservan como movimientos.</p></Confirmar>}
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
