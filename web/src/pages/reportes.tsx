import { useSearchParams } from 'react-router';
import { Download, Printer } from 'lucide-react';
import { formatoDinero } from '../../../shared/dinero.ts';
import { hoy, nombreMes, sumarMeses } from '../../../shared/fechas.ts';
import { usar } from '../api.ts';
import type { Categoria } from '../tipos.ts';
import { Barra, Carga, Dinero, Encabezado, IconoCategoria, Pestanas, Vacio } from '../ui/base.tsx';
import { CampoFecha } from '../ui/fecha.tsx';
import { Columnas } from '../ui/graficos.tsx';

interface Total { ingresos: number; gastos: number; ahorros: number }
interface Reporte { desde: string; hasta: string; meses: number; total: Total; anterior: Total; categorias: { categoria_id: number | null; total: number; cantidad: number }[]; previas: { categoria_id: number | null; total: number }[]; plan: { categoria_id: number | null; total: number }[]; tendencia: ({ mes: string } & Total)[]; comercios: { comercio: string; total: number; cantidad: number }[] }
type Periodo = 'mes' | 'trimestre' | 'anio' | 'rango';

export default function Reportes() {
  const [q, setQ] = useSearchParams();
  const actual = hoy().slice(0, 7);
  const hasta = q.get('hasta') ?? actual;
  const desde = q.get('desde') ?? hasta;
  const periodo = (q.get('p') as Periodo) ?? 'mes';
  const { data: r, error } = usar<Reporte>(`/reportes?desde=${desde}&hasta=${hasta}`);
  const categorias = usar<Categoria[]>('/categorias');
  const elegir = (p: Periodo) => setQ({ p, hasta: p === 'anio' ? `${hasta.slice(0, 4)}-12` : hasta, desde: p === 'mes' ? hasta : p === 'trimestre' ? sumarMeses(hasta, -2) : p === 'anio' ? `${hasta.slice(0, 4)}-01` : desde });
  const poner = (k: 'desde' | 'hasta', v: string) => { if (!v) return; const n = { p: periodo, desde, hasta, [k]: v }; if (periodo === 'mes') n.desde = n.hasta; if (periodo === 'trimestre') n.desde = sumarMeses(n.hasta, -2); if (periodo === 'anio') { n.desde = `${v.slice(0, 4)}-01`; n.hasta = `${v.slice(0, 4)}-12`; } if (n.desde > n.hasta) n[k === 'desde' ? 'hasta' : 'desde'] = v; setQ(n); };
  const controles = <div className="barra-filtros no-imprimir"><Pestanas etiqueta="Periodo" valor={periodo} cambiar={elegir} opciones={[['mes', 'Mes'], ['trimestre', 'Tres meses'], ['anio', 'Año'], ['rango', 'Rango']]} /><div className="acciones">{periodo === 'rango' && <CampoFecha tipo="mes" required aria-label="Desde" valor={desde} cambiar={(e) => poner('desde', e)} />}<CampoFecha tipo="mes" required aria-label="Hasta" valor={hasta} cambiar={(e) => poner('hasta', e)} /></div></div>;
  if (!r) return <><Encabezado titulo="Reportes" />{controles}<Carga error={error} /></>;
  const cat = new Map(categorias.data?.map((c) => [c.id, c]));
  const queda = r.total.ingresos - r.total.gastos - r.total.ahorros;
  const antes = r.anterior.ingresos - r.anterior.gastos - r.anterior.ahorros;
  const hayAntes = r.anterior.ingresos + r.anterior.gastos > 0;
  const deCien = (n: number) => (r.total.ingresos ? Math.round(n / r.total.ingresos * 100) : 0);
  const filas = r.categorias.map((c) => ({ ...c, nombre: c.categoria_id ? cat.get(c.categoria_id)?.nombre ?? '' : 'Sin categoría', previa: r.previas.find((x) => x.categoria_id === c.categoria_id)?.total ?? 0, plan: r.plan.find((x) => x.categoria_id === c.categoria_id)?.total ?? 0 }));
  const pasadas = filas.filter((f) => f.plan > 0 && f.total > f.plan).sort((a, b) => (b.total - b.plan) - (a.total - a.plan));
  const subio = filas.filter((f) => f.previa > 0 && f.total > f.previa).sort((a, b) => (b.total - b.previa) - (a.total - a.previa))[0];
  const bajo = filas.filter((f) => f.previa > f.total).sort((a, b) => (a.total - a.previa) - (b.total - b.previa))[0];
  const hallazgos = [
    ...pasadas.slice(0, 3).map((f) => <>Se pasó <Dinero v={f.total - f.plan} /> del presupuesto en <b>{f.nombre}</b>.</>),
    hayAntes && subio && <><b>{subio.nombre}</b> subió <Dinero v={subio.total - subio.previa} /> frente al periodo anterior.</>,
    hayAntes && bajo && <><b>{bajo.nombre}</b> bajó <Dinero v={bajo.previa - bajo.total} />.</>,
    r.total.ingresos > 0 && (r.total.ahorros > 0 ? <>Ahorró {deCien(r.total.ahorros)} de cada 100 colones que entraron.</> : <>No registró depósitos de ahorro en este periodo.</>),
  ].filter(Boolean);
  const titulo = r.desde === r.hasta ? nombreMes(r.desde) : `${nombreMes(r.desde)} a ${nombreMes(r.hasta)}`;
  return (
    <>
      <Encabezado titulo="Reportes" bajada={titulo}><a className="boton no-imprimir" href="/api/exportar/movimientos.csv"><Download size={16} aria-hidden />Excel (CSV)</a><button type="button" className="boton no-imprimir" onClick={() => window.print()}><Printer size={16} aria-hidden />PDF</button></Encabezado>
      {controles}
      {r.total.ingresos + r.total.gastos + r.total.ahorros === 0 ? <section className="panel"><Vacio titulo="Sin movimientos en este periodo">Elija otro mes para ver el análisis.</Vacio></section> : <>
        <section className="panel cierre reporte">
          <div className="cierre-texto"><h2>{queda >= 0 ? 'Le quedó' : 'Le faltó'}</h2><p className="cifra"><Dinero v={Math.abs(queda)} tono={queda < 0 ? 'negativo' : undefined} /></p>
            {hayAntes && <p className="suave">{queda >= antes ? 'Mejor' : 'Menos'} que el periodo anterior por <Dinero v={Math.abs(queda - antes)} />.</p>}
            <dl className="cuenta"><div><dt>Entró</dt><dd><Dinero v={r.total.ingresos} /></dd></div><div><dt>Gastó</dt><dd><Dinero v={-r.total.gastos} /></dd></div><div><dt>Ahorró</dt><dd><Dinero v={-r.total.ahorros} /></dd></div></dl></div>
          <div><h2>Lo que conviene saber</h2><ul className="hallazgos">{hallazgos.map((h, i) => <li key={i}>{h}</li>)}</ul></div>
        </section>
        <section className="panel"><h2>Últimos doce meses</h2><Columnas alto={250} datos={r.tendencia as unknown as ({ mes: string } & Record<string, number>)[]} series={[{ clave: 'ingresos', nombre: 'Ingresos', color: 1 }, { clave: 'gastos', nombre: 'Gastos', color: 2 }, { clave: 'ahorros', nombre: 'Ahorros', color: 3 }]} /></section>
        <div className="dos">
          <section className="panel"><h2>Gasto por categoría</h2>{filas.length === 0 ? <Vacio titulo="Sin gastos" /> : <ul className="lista">{filas.map((f) => <li key={f.categoria_id ?? 0}><IconoCategoria c={f.categoria_id ? cat.get(f.categoria_id) : null} /><span className="crece"><b>{f.nombre}</b><Barra valor={f.total} total={filas[0]!.total} tono={f.plan && f.total > f.plan ? 'negativo' : 'primario'} /><small>{f.plan ? `Presupuesto ${formatoDinero(f.plan)}` : 'Sin plan'}{hayAntes && `, antes ${formatoDinero(f.previa)}`}</small></span><span className="derecha"><Dinero v={f.total} /><small>{Math.round(f.total / r.total.gastos * 100)} %</small></span></li>)}</ul>}</section>
          <section className="panel"><h2>Comercios donde más gastó</h2>{r.comercios.length === 0 ? <Vacio titulo="Sin compras">Aquí aparecen las compras de sus tarjetas.</Vacio> : <ul className="lista">{r.comercios.map((c) => <li key={c.comercio}><span className="crece"><b>{c.comercio || 'Sin descripción'}</b><Barra valor={c.total} total={r.comercios[0]!.total} /></span><span className="derecha"><Dinero v={c.total} /><small>{c.cantidad} {c.cantidad === 1 ? 'compra' : 'compras'}</small></span></li>)}</ul>}</section>
        </div></>}
    </>
  );
}
