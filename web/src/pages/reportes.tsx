import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Download, Printer } from 'lucide-react';
import { formatoDinero } from '../../../shared/dinero.ts';
import { fechaCorta, fechaLarga, hoy, mesDe, mesesEntre, nombreMes, sumarMeses } from '../../../shared/fechas.ts';
import { usar } from '../api.ts';
import type { Categoria } from '../tipos.ts';
import { Barra, Carga, Dinero, Encabezado, IconoCategoria, Pestanas, Vacio } from '../ui/base.tsx';
import { CampoFecha } from '../ui/fecha.tsx';
import { Columnas } from '../ui/graficos.tsx';
import { Patrimonio } from '../ui/patrimonio.tsx';

interface Total { ingresos: number; gastos: number; ahorros: number }
interface Reporte { desde: string; hasta: string; meses: number; total: Total; anterior: Total; categorias: { categoria_id: number | null; total: number; cantidad: number }[]; previas: { categoria_id: number | null; total: number }[]; plan: { categoria_id: number | null; total: number }[]; tendencia: ({ mes: string } & Total)[]; comercios: { comercio: string; total: number; cantidad: number }[];
  historia: { categoria_id: number | null; mes: string; total: number }[]; historia_desde: string; mayores: { id: number; fecha: string; comercio: string; categoria_id: number | null; total: number }[]; repetidos: { comercio: string; meses: number; total: number; ultima: string }[] }
type Periodo = 'mes' | 'trimestre' | 'anio' | 'rango';

export default function Reportes() {
  const [q, setQ] = useSearchParams();
  const [elegida, setElegida] = useState<number | null>();
  const actual = hoy().slice(0, 7);
  const periodo = (q.get('p') as Periodo) ?? 'mes';
  const porDias = periodo === 'rango';
  const hasta = q.get('hasta') ?? actual;
  const desde = q.get('desde') ?? hasta;
  const mesFin = mesDe(hasta);
  const { data: r, error } = usar<Reporte>(`/reportes?desde=${desde}&hasta=${hasta}`);
  const categorias = usar<Categoria[]>('/categorias');
  // El año en curso llega hasta este mes: así se compara con un periodo del mismo largo.
  const ajustar = (p: Periodo, m: string) => (p === 'mes' ? { desde: m, hasta: m } : p === 'trimestre' ? { desde: sumarMeses(m, -2), hasta: m } : { desde: `${m.slice(0, 4)}-01`, hasta: m.slice(0, 4) === actual.slice(0, 4) ? actual : `${m.slice(0, 4)}-12` });
  const elegir = (p: Periodo) => { setElegida(undefined); setQ({ p, ...(p === 'rango' ? { desde: `${mesDe(desde)}-01`, hasta: mesFin === actual ? hoy() : `${mesFin}-28` } : ajustar(p, mesFin)) }); };
  const poner = (k: 'desde' | 'hasta', v: string) => { if (!v) return; if (!porDias) { setQ({ p: periodo, ...ajustar(periodo, v) }); return; } const n = { p: periodo, desde, hasta, [k]: v }; if (n.desde > n.hasta) n[k === 'desde' ? 'hasta' : 'desde'] = v; setQ(n); };
  const controles = <div className="barra-filtros no-imprimir"><Pestanas etiqueta="Periodo" valor={periodo} cambiar={elegir} opciones={[['mes', 'Mes'], ['trimestre', 'Tres meses'], ['anio', 'Año'], ['rango', 'Fechas']]} /><div className="acciones">{porDias && <><CampoFecha required aria-label="Desde" valor={desde} cambiar={(e) => poner('desde', e)} /><span>a</span></>}<CampoFecha tipo={porDias ? 'fecha' : 'mes'} required aria-label={porDias ? 'Hasta' : 'Mes'} valor={hasta} cambiar={(e) => poner('hasta', e)} /></div></div>;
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
  const mayor = filas[0];
  const vista = filas.find((f) => f.categoria_id === elegida) ?? mayor;
  const historia = vista ? mesesEntre(r.historia_desde, mesDe(r.hasta)).map((mes) => ({ mes, total: r.historia.find((h) => h.mes === mes && h.categoria_id === vista.categoria_id)?.total ?? 0 })) : [];
  const conGasto = historia.filter((h) => h.total > 0);
  const alto = conGasto.length > 1 ? conGasto.reduce((a, b) => (b.total > a.total ? b : a)) : undefined;
  const pico = alto && conGasto.some((h) => h.total < alto.total) ? alto : undefined;
  const hallazgos = [
    mayor && <>En lo que más gastó fue <b>{mayor.nombre}</b>: <Dinero v={mayor.total} />, {Math.round(mayor.total / r.total.gastos * 100)} de cada 100 colones.</>,
    ...pasadas.slice(0, 3).map((f) => <>Se pasó <Dinero v={f.total - f.plan} /> del presupuesto en <b>{f.nombre}</b>.</>),
    hayAntes && subio && <><b>{subio.nombre}</b> subió <Dinero v={subio.total - subio.previa} /> frente al periodo anterior.</>,
    hayAntes && bajo && <><b>{bajo.nombre}</b> bajó <Dinero v={bajo.previa - bajo.total} />.</>,
    r.total.ingresos > 0 && (r.total.ahorros > 0 ? <>Ahorró {deCien(r.total.ahorros)} de cada 100 colones que entraron.</> : <>No registró depósitos de ahorro en este periodo.</>),
  ].filter(Boolean);
  const titulo = r.desde.length > 7 ? (r.desde === r.hasta ? fechaLarga(r.desde) : `${fechaLarga(r.desde)} a ${fechaLarga(r.hasta)}`) : r.desde === r.hasta ? nombreMes(r.desde) : `${nombreMes(r.desde)} a ${nombreMes(r.hasta)}`;
  return (
    <>
      <Encabezado titulo="Reportes" bajada={titulo}><a className="boton no-imprimir" href="/api/exportar/movimientos.csv"><Download size={16} aria-hidden />Excel (CSV)</a><button type="button" className="boton no-imprimir" onClick={() => window.print()}><Printer size={16} aria-hidden />PDF</button></Encabezado>
      {controles}
      {r.total.ingresos + r.total.gastos + r.total.ahorros === 0 ? <section className="panel"><Vacio titulo="Sin movimientos en este periodo">Elija otras fechas para ver el análisis.</Vacio></section> : <>
        <section className="panel cierre reporte">
          <div className="cierre-texto"><h2>{queda >= 0 ? 'Le quedó' : 'Le faltó'}</h2><p className="cifra"><Dinero v={Math.abs(queda)} tono={queda < 0 ? 'negativo' : undefined} /></p>
            {hayAntes && <p className="suave">{queda >= antes ? 'Mejor' : 'Menos'} que el periodo anterior por <Dinero v={Math.abs(queda - antes)} />.</p>}
            <dl className="cuenta"><div><dt>Entró</dt><dd><Dinero v={r.total.ingresos} /></dd></div><div><dt>Gastó</dt><dd><Dinero v={-r.total.gastos} /></dd></div><div><dt>Ahorró</dt><dd><Dinero v={-r.total.ahorros} /></dd></div></dl></div>
          <div><h2>Lo que conviene saber</h2><ul className="hallazgos">{hallazgos.map((h, i) => <li key={i}>{h}</li>)}</ul></div>
        </section>
        {vista && <section className="panel en-que">
          <div><h2>En qué se fue su dinero</h2><ul className="escoger">{filas.map((f) => <li key={f.categoria_id ?? 0}><button type="button" aria-pressed={f === vista} onClick={() => setElegida(f.categoria_id)}><IconoCategoria c={f.categoria_id ? cat.get(f.categoria_id) : null} /><span className="crece"><b>{f.nombre}</b><Barra valor={f.total} total={filas[0]!.total} tono={f.plan && f.total > f.plan ? 'negativo' : 'primario'} /></span><span className="derecha"><Dinero v={f.total} /><small>{Math.round(f.total / r.total.gastos * 100)} %</small></span></button></li>)}</ul></div>
          <div className="detalle-cat"><h2>{vista.nombre}, mes a mes</h2>
            <Columnas alto={230} datos={historia} series={[{ clave: 'total', nombre: vista.nombre, color: 6 }]} />
            <dl className="cuenta"><div><dt>En este periodo</dt><dd><Dinero v={vista.total} /></dd></div>{vista.plan > 0 && <div><dt>Presupuesto</dt><dd><Dinero v={vista.plan} /></dd></div>}{hayAntes && <div><dt>Periodo anterior</dt><dd><Dinero v={vista.previa} /></dd></div>}{conGasto.length > 1 && <div><dt>Promedio por mes</dt><dd><Dinero v={Math.round(conGasto.reduce((t, h) => t + h.total, 0) / conGasto.length)} /></dd></div>}{pico && <div><dt>El mes más alto, {nombreMes(pico.mes)}</dt><dd><Dinero v={pico.total} /></dd></div>}</dl>
            <Link className="boton chico no-imprimir" to={`/movimientos?mes=${mesDe(r.hasta)}&categoria=${vista.categoria_id ?? 'sin'}`}>Ver los movimientos de {nombreMes(mesDe(r.hasta), false)}</Link></div>
        </section>}
        <section className="panel"><h2>Últimos doce meses</h2><Columnas alto={250} datos={r.tendencia as unknown as ({ mes: string } & Record<string, number>)[]} series={[{ clave: 'ingresos', nombre: 'Ingresos', color: 1 }, { clave: 'gastos', nombre: 'Gastos', color: 2 }, { clave: 'ahorros', nombre: 'Ahorros', color: 3 }]} /></section>
        <div className="dos">
          <section className="panel"><h2>Dónde más compró</h2>{r.comercios.length === 0 ? <Vacio titulo="Sin compras">Aquí aparecen las compras de sus tarjetas.</Vacio> : <ul className="lista">{r.comercios.map((c) => <li key={c.comercio}><span className="crece"><b>{c.comercio || 'Sin descripción'}</b><Barra valor={c.total} total={r.comercios[0]!.total} /></span><span className="derecha"><Dinero v={c.total} /><small>{c.cantidad} {c.cantidad === 1 ? 'compra' : 'compras'}</small></span></li>)}</ul>}</section>
          <div className="pila">
            {r.mayores.length > 0 && <section className="panel"><h2>Las compras más grandes</h2><ul className="lista">{r.mayores.map((m) => <li key={m.id}><IconoCategoria c={m.categoria_id ? cat.get(m.categoria_id) : null} /><Link className="crece" to={`/movimientos/${m.id}`}><b>{m.comercio || 'Sin descripción'}</b><small>{fechaCorta(m.fecha)}</small></Link><span className="derecha"><Dinero v={m.total} /></span></li>)}</ul></section>}
            {r.repetidos.length > 0 && <section className="panel"><h2>Cobros que se repiten</h2><p className="suave">Le cobran casi lo mismo cada mes. Suman <Dinero v={r.repetidos.reduce((t, x) => t + x.total, 0)} /> al mes.</p><ul className="lista">{r.repetidos.map((x) => <li key={x.comercio}><span className="crece"><b>{x.comercio}</b><small>En {x.meses} de los últimos 6 meses, el último el {fechaCorta(x.ultima)}</small></span><span className="derecha"><Dinero v={x.total} /></span></li>)}</ul></section>}
          </div>
        </div></>}
      <Patrimonio />
    </>
  );
}
