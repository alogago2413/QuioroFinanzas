import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ChevronLeft, FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import { aCentimos } from '../../../shared/dinero.ts';
import { fechaLarga, hoy, nombreMes } from '../../../shared/fechas.ts';
import { calcularSalario, type AjustesPlanilla, type Componente, type DeudaPlanilla, type EntradaSalario, type Incentivo, type ResultadoIncentivo, type Rubro } from '../../../shared/planilla.ts';
import { usar, usarAccion } from '../api.ts';
import type { Estado, Perfil } from '../tipos.ts';
import { avisar } from '../ui/avisos.ts';
import { pagosDeSalario, porSemanas } from '../../../shared/periodos.ts';
import { PAGO_ES, usarPago } from '../dividir.ts';
import { Borrar } from '../ui/borrar.tsx';
import { CompartirPdf } from '../ui/compartir-pdf.tsx';
import { Acciones, CampoMonto, Carga, Dinero, Encabezado, Formulario, Pestanas, Vacio, Ventana, type Valores } from '../ui/base.tsx';
import { CampoFecha } from '../ui/fecha.tsx';
import { EditorEmpresa, Empresas, type Empresa } from './empresas.tsx';

export interface Salario { id: number; anio: number; mes: number; fecha_pago: string; bruto: number; de_ley: number; voluntarias: number; neto: number; primera: number; segunda: number; componentes: Componente[]; entrada: EntradaSalario | null; nota: string; empresa_id: number }
interface DeudaRebajada { id: number; nombre: string; acreedor: string; cuota: number; cargo: number; saldo: number; tasa: number; empresa_id: number | null }
interface DeEmpresa extends Empresa { rubros: Rubro[]; ajustes: AjustesPlanilla; incentivos: ResultadoIncentivo[] }
interface Respuesta { deudas: DeudaRebajada[]; anio: number; empresas: DeEmpresa[]; en_plan: string[]; salarios: Salario[] }
/** Lo de una sola empresa. Una deuda sin empresa indicada se ofrece en todas, apagada si hay más de una. */
interface Datos extends DeEmpresa { deudas: (DeudaRebajada & { dudosa: boolean })[]; salarios: Salario[]; varias: boolean }
const deEmpresa = (r: Respuesta, e: DeEmpresa): Datos => {
  const varias = r.empresas.filter((x) => x.activo).length > 1;
  return { ...e, varias, deudas: r.deudas.filter((x) => x.empresa_id == null || x.empresa_id === e.id).map((x) => ({ ...x, dudosa: varias && x.empresa_id == null })), salarios: r.salarios.filter((s) => s.empresa_id === e.id) };
};
const mesIso = (s: { anio: number; mes: number }) => `${s.anio}-${String(s.mes).padStart(2, '0')}`;
/** Lo que se propone rebajar: la cuota o, si ya falta menos, lo que queda con el interés del mes. */
const rebajo = (d: DeudaRebajada) => Math.min(d.cuota, d.saldo + d.cargo + Math.round(d.saldo * d.tasa / 1200)) / 100;
const nombreDeuda = (d: DeudaRebajada) => (d.acreedor ? `${d.nombre}, ${d.acreedor}` : d.nombre);
const C = ({ v }: { v: number }) => <Dinero v={aCentimos(v)} />;

/** La colilla en PDF, dentro del sistema. */
function VerPdf({ s, empresa }: { s: Salario; empresa: Empresa }) {
  const perfil = usar<Perfil>('/perfil').data;
  const nombre = usar<Estado>('/acceso/estado').data?.usuario?.nombre;
  const [ver, setVer] = useState(false);
  return <><button type="button" className="boton" disabled={!perfil || !nombre} onClick={() => setVer(true)}><FileText size={16} aria-hidden />Ver PDF</button>
    {ver && perfil && nombre && <CompartirPdf titulo={`Colilla de ${nombreMes(mesIso(s))}`} cerrar={() => setVer(false)} preparar={async () => (await import('../pdf-colilla.ts')).pdfColilla(s, nombre, perfil, empresa)} />}</>;
}

/** La colilla completa, en su propia página. */
function BorrarSalario({ s, cerrar, despues }: { s: Salario; cerrar: () => void; despues?: () => void }) {
  return <Borrar que="salario" ruta={`/salarios/${s.id}`} listo="Salario borrado" cerrar={cerrar} despues={despues}>Se borrará el salario de {nombreMes(mesIso(s))}. También dejará de contar para el aguinaldo{s.entrada?.deudas?.some((x) => x.activo) && ' y se quitarán los pagos de deudas que anotó'}.</Borrar>;
}
function Colilla({ s, empresa, editar }: { s: Salario; empresa: Empresa; editar: () => void }) {
  const accion = usarAccion();
  const navegar = useNavigate();
  const [borrar, setBorrar] = useState(false);
  const pago = usarPago();
  const pagos = pagosDeSalario(s, mesIso(s), pago);
  const grupo = (t: string, f: (c: Componente) => boolean) => { const l = s.componentes.filter(f); return l.length > 0 && <tbody><tr className="sub"><th colSpan={2}>{t}</th></tr>{l.map((c, i) => <tr key={i}><td>{c.deuda_id ? <Link to={`/deudas/${c.deuda_id}`}>{c.nombre}</Link> : c.nombre}{c.tasa > 0 && <small> {c.tasa.toLocaleString('es-CR')} %</small>}</td><td className="num"><C v={c.monto} /></td></tr>)}</tbody>; };
  return (
    <>
      <Link to={`/salarios?anio=${s.anio}`} className="volver no-imprimir"><ChevronLeft size={16} aria-hidden />Salarios</Link>
      <Encabezado titulo={`Salario de ${nombreMes(mesIso(s))}`} bajada={<>{empresa.nombre}, pago del {fechaLarga(s.fecha_pago)}{s.nota && `. ${s.nota}`}</>}><div className="acciones no-imprimir"><VerPdf s={s} empresa={empresa} /><button type="button" className="boton" onClick={editar}><Pencil size={16} aria-hidden />{s.entrada ? 'Editar' : 'Recalcular'}</button><button type="button" className="boton texto-peligro" onClick={() => setBorrar(true)}><Trash2 size={15} aria-hidden />Borrar</button>
        <button type="button" className="boton primario" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: `/salarios/${s.id}/al-plan`, listo: 'El salario está en el presupuesto' })}>Llevar al presupuesto</button></div></Encabezado>
      <div className="kpis">
        <div data-tono="heroe"><span className="rot">Neto</span><span className="valor"><Dinero v={s.neto} /></span><small>Lo que recibe</small></div>
        <div data-tono="entra"><span className="rot">Bruto</span><span className="valor"><Dinero v={s.bruto} /></span></div>
        <div data-tono="sale"><span className="rot">Deducciones</span><span className="valor"><Dinero v={s.de_ley + s.voluntarias} /></span><small>{s.bruto > 0 && `${((s.de_ley + s.voluntarias) / s.bruto * 100).toLocaleString('es-CR', { maximumFractionDigits: 1 })} % del bruto`}</small></div>
        {pagos.length > 1 && <div data-tono="info"><span className="rot">Cada {PAGO_ES[pago.forma]}</span><span className="valor"><Dinero v={pagos[0]!.monto} /></span><small>{porSemanas(pago.forma) ? `en ${pagos.length} pagos` : <>y <Dinero v={s.segunda} /> en la segunda</>}</small></div>}
      </div>
      <section className="panel"><table>{grupo('Ingresos', (c) => c.clase === 'ingreso')}{grupo('Deducciones de ley', (c) => c.clase === 'deduccion' && c.de_ley)}{grupo('Otras deducciones', (c) => c.clase === 'deduccion' && !c.de_ley)}
        <tfoot><tr><td>Salario bruto</td><td className="num"><Dinero v={s.bruto} /></td></tr><tr><td>Total de deducciones</td><td className="num"><Dinero v={-(s.de_ley + s.voluntarias)} /></td></tr><tr className="total"><td>Salario neto</td><td className="num"><Dinero v={s.neto} /></td></tr>{pagos.length > 1 && pagos.map((p) => <tr key={p.nombre}><td>{p.nombre}</td><td className="num"><Dinero v={p.monto} /></td></tr>)}</tfoot></table></section>
      {borrar && <BorrarSalario s={s} cerrar={() => setBorrar(false)} despues={() => navegar('/salarios')} />}
    </>
  );
}

function EditorSalario({ d, s, cerrar, escoger }: { d: Datos; s?: Salario; cerrar: () => void; escoger?: ReactNode }) {
  const { forma } = usarPago();
  const accion = usarAccion();
  const base = d.rubros.find((r) => r.es_base);
  const lista = d.rubros.filter((r) => r.activo && !r.es_base);
  const previo = d.salarios.find((x) => x.entrada)?.entrada;
  const [mes, setMes] = useState(s ? mesIso(s) : hoy().slice(0, 7));
  const [fecha, setFecha] = useState(s?.fecha_pago ?? hoy());
  const [nota, setNota] = useState(s?.nota ?? '');
  const [e, setE] = useState<EntradaSalario>(() => {
    const de = s?.entrada ?? (s ? null : previo);
    return {
      base: de?.base ?? s?.componentes[0]?.monto ?? base?.valor ?? 0, otros_ingresos: s?.entrada?.otros_ingresos ?? 0, otras_deducciones: s?.entrada?.otras_deducciones ?? 0, primera: s?.entrada?.primera ?? null,
      rubros: Object.fromEntries(d.rubros.filter((r) => r.activo).map((r) => { const x = de?.rubros[r.id]; return [r.id, { activo: x?.activo ?? true, valor: s?.entrada && x ? x.valor : r.valor, retroactivo: s?.entrada?.rubros[r.id]?.retroactivo ?? 0 }]; })),
      // Uno nuevo trae todas las deudas de planilla. Al editar, las que no estaban entran apagadas para no cobrarlas sin querer.
      deudas: [...(s?.entrada?.deudas ?? []), ...d.deudas.filter((x) => x.saldo > 0 && !s?.entrada?.deudas?.some((y) => y.id === x.id)).map((x) => ({ id: x.id, nombre: nombreDeuda(x), activo: !s && !x.dudosa, valor: rebajo(x) }))],
    };
  });
  const r = useMemo(() => calcularSalario(e, d.rubros, d.ajustes), [e, d]);
  const rubro = (id: number, x: Partial<EntradaSalario['rubros'][string]>) => setE((a) => ({ ...a, rubros: { ...a.rubros, [id]: { ...a.rubros[id]!, ...x } } }));
  const deuda = (id: number, x: Partial<DeudaPlanilla>) => setE((a) => ({ ...a, deudas: a.deudas!.map((y) => (y.id === id ? { ...y, ...x } : y)) }));
  const montoDe = (n: string) => r.componentes.find((c) => c.nombre === n)?.monto ?? 0;
  const guardar = () => {
    const [anio, m] = mes.split('-').map(Number);
    accion.mutate({ ruta: s ? `/salarios/${s.id}` : '/salarios', metodo: s ? 'PUT' : 'POST', cuerpo: { empresa_id: d.id, anio, mes: m, fecha_pago: fecha, nota, entrada: { ...e, deudas: e.deudas!.map(({ id, activo, valor }) => ({ id, activo, valor })) } }, listo: 'Salario guardado' }, { onSuccess: cerrar });
  };
  const filas = (clase: Rubro['clase']) => lista.filter((x) => x.clase === clase).map((x) => {
    const v = e.rubros[x.id]!;
    return (
      <div key={x.id} className="rubro" data-inactivo={!v.activo || undefined}>
        <label className="interruptor"><input type="checkbox" checked={v.activo} onChange={(ev) => rubro(x.id, { activo: ev.target.checked })} /><span><b>{x.nombre}</b></span></label>
        {x.calculo === 'porcentaje' ? <span className="porcentaje"><input type="number" step="any" min={0} max={100} aria-label={`Porcentaje de ${x.nombre}`} value={v.valor} onChange={(ev) => rubro(x.id, { valor: Number(ev.target.value) })} />%</span> : <CampoMonto valor={aCentimos(v.valor)} cambiar={(m) => rubro(x.id, { valor: m / 100 })} />}
        <C v={v.activo ? montoDe(x.nombre) : 0} />
      </div>
    );
  });
  return (
    <Ventana titulo={s ? `Salario de ${nombreMes(mesIso(s))}` : 'Nuevo salario'} cerrar={cerrar} ancha>
      <form onSubmit={(ev) => { ev.preventDefault(); guardar(); }}>
        <div className="cuerpo planilla">
          <div>
            {escoger}
            <div className="campos">
              <div className="campo" data-media><label htmlFor="s-mes">Mes</label><CampoFecha id="s-mes" tipo="mes" required valor={mes} cambiar={(x) => setMes(x)} /></div>
              <div className="campo" data-media><label htmlFor="s-fecha">Fecha de pago</label><CampoFecha id="s-fecha" required valor={fecha} cambiar={(x) => setFecha(x)} /></div>
              <div className="campo" data-media><label htmlFor="s-base">{base?.nombre ?? 'Salario base'}</label><CampoMonto id="s-base" requerido valor={aCentimos(e.base)} cambiar={(m) => setE((a) => ({ ...a, base: m / 100 }))} /></div>
              <div className="campo" data-media><label htmlFor="s-otros">Otros ingresos</label><CampoMonto id="s-otros" valor={aCentimos(e.otros_ingresos)} cambiar={(m) => setE((a) => ({ ...a, otros_ingresos: m / 100 }))} /></div>
            </div>
            {lista.some((x) => x.clase === 'ingreso') && <><h3>Ingresos</h3>{filas('ingreso')}</>}
            <h3>Deducciones</h3>{filas('deduccion')}
            {e.deudas!.length > 0 && <><h3>Préstamos que le rebajan</h3>{e.deudas!.map((x) => (
              <div key={x.id} className="rubro" data-inactivo={!x.activo || undefined}>
                <label className="interruptor"><input type="checkbox" checked={x.activo} onChange={(ev) => deuda(x.id, { activo: ev.target.checked })} /><span><b>{x.nombre}</b></span></label>
                <CampoMonto valor={aCentimos(x.valor)} cambiar={(m) => deuda(x.id, { valor: m / 100 })} /><C v={x.activo ? x.valor : 0} />
              </div>))}<p className="suave">Al guardar el salario, estos pagos se anotan solos en cada deuda.</p></>}
            <div className="campos">
              <div className="campo" data-media><label htmlFor="s-ded">Otras deducciones</label><CampoMonto id="s-ded" valor={aCentimos(e.otras_deducciones)} cambiar={(m) => setE((a) => ({ ...a, otras_deducciones: m / 100 }))} /></div>
              {forma === 'quincenal' && <div className="campo" data-media><label htmlFor="s-pri">Adelanto, I quincena</label><CampoMonto id="s-pri" valor={aCentimos(e.primera ?? 0)} cambiar={(m) => setE((a) => ({ ...a, primera: m ? m / 100 : null }))} /><small>Vacío: {d.ajustes.adelanto} % del neto.</small></div>}
              <div className="campo"><label htmlFor="s-nota">Nota <i>(opcional)</i></label><input id="s-nota" maxLength={500} value={nota} onChange={(x) => setNota(x.target.value)} /></div>
              <details><summary>Pagos retroactivos</summary>{d.rubros.filter((x) => x.activo).map((x) => <div key={x.id} className="rubro"><label htmlFor={`rt-${x.id}`}>{x.nombre}</label><CampoMonto id={`rt-${x.id}`} valor={aCentimos(e.rubros[x.id]!.retroactivo)} cambiar={(m) => rubro(x.id, { retroactivo: m / 100 })} /></div>)}</details>
            </div>
          </div>
          <aside className="resultado" aria-live="polite"><small>Salario neto</small><p className="cifra media"><C v={r.neto} /></p>
            <dl className="cuenta"><div><dt>Bruto</dt><dd><C v={r.bruto} /></dd></div><div><dt>De ley</dt><dd><C v={-(r.de_ley - r.renta)} /></dd></div><div><dt>Renta</dt><dd><C v={-r.renta} /></dd></div><div><dt>Otras</dt><dd><C v={-r.voluntarias} /></dd></div>{forma === 'quincenal' && <><div><dt>I quincena</dt><dd><C v={r.primera} /></dd></div><div><dt>II quincena</dt><dd><C v={r.segunda} /></dd></div></>}</dl></aside>
        </div>
        <footer><button type="button" className="boton" onClick={cerrar}>Cancelar</button><button type="submit" className="boton primario" disabled={accion.isPending}>Guardar salario</button></footer>
      </form>
    </Ventana>
  );
}

const MESES12 = Array.from({ length: 12 }, (_, i) => i + 1);
function EditorIncentivo({ d, inc, cerrar }: { d: Datos; inc?: Incentivo; cerrar: () => void }) {
  const accion = usarAccion();
  const [x, setX] = useState<Incentivo>(inc ?? { id: `inc_${Date.now().toString(36)}`, nombre: '', activo: true, modo: 'promedio', meses: MESES12.map((mes) => ({ mes, anio: 0 })), incluye: [], rubros_deduccion: [], mes_pago: 12 });
  const guardar = (incentivos: Incentivo[], listo: string) => accion.mutate({ ruta: `/salarios/ajustes/${d.id}`, metodo: 'PUT', cuerpo: { ...d.ajustes, incentivos }, listo }, { onSuccess: cerrar });
  const alternar = <T,>(l: T[], v: T) => (l.includes(v) ? l.filter((k) => k !== v) : [...l, v]);
  const conMes = (mes: number, anio: number) => x.meses.some((m) => m.mes === mes && m.anio === anio);
  return (
    <Ventana titulo={inc ? inc.nombre : 'Nuevo incentivo'} cerrar={cerrar}><form onSubmit={(e) => { e.preventDefault(); guardar(inc ? d.ajustes.incentivos.map((i) => (i.id === x.id ? x : i)) : [...d.ajustes.incentivos, x], 'Incentivo guardado'); }}>
      <div className="cuerpo campos">
        <div className="campo"><label htmlFor="i-n">Nombre</label><input id="i-n" required maxLength={60} value={x.nombre} onChange={(e) => setX({ ...x, nombre: e.target.value })} /></div>
        <div className="campo" role="group" aria-label="Cálculo"><span className="rotulo">Cálculo</span><Pestanas etiqueta="Cálculo" valor={x.modo} cambiar={(modo) => setX({ ...x, modo })} opciones={[['promedio', 'Promedio de los meses'], ['suma', 'Suma de los meses']]} /></div>
        {([[-1, 'Meses del año anterior'], [0, 'Meses del mismo año']] as const).map(([anio, t]) => <div key={anio} className="campo" role="group" aria-label={t}><span className="rotulo">{t}</span><div className="fichas">{MESES12.map((mes) => <button key={mes} type="button" aria-pressed={conMes(mes, anio)} onClick={() => setX({ ...x, meses: conMes(mes, anio) ? x.meses.filter((m) => m.mes !== mes || m.anio !== anio) : [...x.meses, { mes, anio }] })}>{nombreMes(`2026-${String(mes).padStart(2, '0')}`, false).slice(0, 3)}</button>)}</div></div>)}
        {d.ajustes.incentivos.filter((i) => i.id !== x.id).map((i) => <label key={i.id} className="interruptor"><input type="checkbox" checked={x.incluye.includes(i.id)} onChange={() => setX({ ...x, incluye: alternar(x.incluye, i.id) })} /><span><b>Sumar {i.nombre.toLowerCase()} a la base</b></span></label>)}
        <div className="campo" role="group" aria-label="Deducciones"><span className="rotulo">Deducciones que se le aplican</span><div className="fichas">{d.rubros.filter((r) => r.clase === 'deduccion' && r.activo).map((r) => <button key={r.id} type="button" aria-pressed={x.rubros_deduccion.includes(r.id)} onClick={() => setX({ ...x, rubros_deduccion: alternar(x.rubros_deduccion, r.id) })}>{r.nombre}</button>)}</div></div>
        <label className="interruptor"><input type="checkbox" checked={x.activo} onChange={(e) => setX({ ...x, activo: e.target.checked })} /><span><b>Activo</b></span></label>
      </div>
      <footer>{inc && <button type="button" className="boton texto-peligro" onClick={() => guardar(d.ajustes.incentivos.filter((i) => i.id !== inc.id).map((i) => ({ ...i, incluye: i.incluye.filter((k) => k !== inc.id) })), 'Incentivo borrado')}>Borrar</button>}<button type="button" className="boton" onClick={cerrar}>Cancelar</button><button type="submit" className="boton primario" disabled={accion.isPending || !x.meses.length}>Guardar</button></footer>
    </form></Ventana>
  );
}

function Ajustes({ d }: { d: Datos }) {
  const { forma } = usarPago();
  const accion = usarAccion();
  const [rubro, setRubro] = useState<Rubro | 'nuevo' | null>(null);
  const [quitar, setQuitar] = useState<Rubro | null>(null);
  const [tramos, setTramos] = useState(d.ajustes.tramos);
  const [general, setGeneral] = useState(d.ajustes);
  return (
    <div className="dos">
      <section className="panel"><div className="panel-alto"><h2>Rubros del salario</h2><button type="button" className="boton chico" onClick={() => setRubro('nuevo')}><Plus size={15} aria-hidden />Agregar</button></div>
        {!d.rubros.some((r) => r.clase === 'deduccion') && <p className="suave">Todavía no tiene deducciones. <button type="button" className="enlace" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: '/salarios/rubros/sugeridos', cuerpo: { empresa_id: d.id }, listo: 'Deducciones agregadas' })}>Agregar las usuales de Costa Rica</button></p>}
        <ul className="lista">{d.rubros.map((r) => <li key={r.id} data-inactivo={!r.activo || undefined}><button type="button" className="crece sin-estilo" onClick={() => setRubro(r)}><b>{r.nombre}</b><small>{r.es_base ? 'Base' : r.clase === 'ingreso' ? 'Ingreso' : r.de_ley ? 'Deducción de ley' : 'Deducción voluntaria'}</small></button><b>{r.calculo === 'porcentaje' ? `${r.valor.toLocaleString('es-CR')} %` : <C v={r.valor} />}</b><Acciones nombre={r.nombre} editar={() => setRubro(r)} borrar={r.es_base ? undefined : () => setQuitar(r)} /></li>)}
          {d.deudas.map((x) => <li key={`d${x.id}`} data-inactivo={x.saldo <= 0 || undefined}><Link className="crece sin-estilo" to={`/deudas/${x.id}`}><b>{nombreDeuda(x)}</b><small>{x.saldo > 0 ? 'Préstamo rebajado del salario' : 'Préstamo ya cancelado'}</small></Link><b><C v={x.cuota / 100} /></b><span className="fila-acciones"><Link className="boton chico" to={`/deudas/${x.id}`}>Ver la deuda</Link></span></li>)}</ul>
        <p className="suave">Un préstamo que le rebajan se agrega en <Link to="/deudas">Deudas</Link>, escogiendo “Me la rebajan del salario”.</p></section>
      <section className="panel"><h2>Renta y adelanto</h2>
        <form className="campos" onSubmit={(e) => { e.preventDefault(); accion.mutate({ ruta: `/salarios/ajustes/${d.id}`, metodo: 'PUT', cuerpo: { ...general, tramos }, listo: 'Ajustes guardados' }); }}>
          {forma === 'quincenal' && <div className="campo"><label htmlFor="a-ad">Adelanto de la I quincena (% del neto)</label><input id="a-ad" type="number" min={0} max={100} step="any" value={general.adelanto} onChange={(e) => setGeneral({ ...general, adelanto: Number(e.target.value) })} /></div>}
          <label className="interruptor"><input type="checkbox" checked={general.aplicar_renta} onChange={(e) => setGeneral({ ...general, aplicar_renta: e.target.checked })} /><span><b>Calcular impuesto sobre la renta</b></span></label>
          {general.aplicar_renta && <>
            <div className="campo"><label htmlFor="a-br">La renta se calcula sobre</label><select id="a-br" value={general.base_renta} onChange={(e) => setGeneral({ ...general, base_renta: e.target.value as AjustesPlanilla['base_renta'] })}><option value="bruto">El salario bruto</option><option value="deducciones_ley">El bruto menos deducciones de ley</option><option value="tasa_ccss">El bruto menos un porcentaje</option></select></div>
            {general.base_renta === 'tasa_ccss' && <div className="campo"><label htmlFor="a-tc">Porcentaje por rebajar</label><input id="a-tc" type="number" min={0} max={100} step="any" value={general.tasa_ccss} onChange={(e) => setGeneral({ ...general, tasa_ccss: Number(e.target.value) })} /></div>}
            <div className="tabla-caja"><table><thead><tr><th>Desde</th><th>Hasta</th><th>Tasa %</th></tr></thead><tbody>{tramos.map((t, i) => <tr key={i}><td><C v={t.desde} /></td>
              <td>{t.hasta == null ? 'En adelante' : <CampoMonto valor={aCentimos(t.hasta)} cambiar={(m) => setTramos(tramos.map((x, k) => (k === i ? { ...x, hasta: m / 100 } : k === i + 1 ? { ...x, desde: m / 100 } : x)))} />}</td>
              <td><input type="number" min={0} max={100} step="any" aria-label={`Tasa del tramo ${i + 1}`} value={t.tasa} onChange={(e) => setTramos(tramos.map((x, k) => (k === i ? { ...x, tasa: Number(e.target.value) } : x)))} /></td></tr>)}</tbody></table></div>
            <small className="suave">Hacienda actualiza los tramos cada año y la CCSS cambia sus porcentajes. Compárelos con su colilla.</small></>}
          <button type="submit" className="boton primario" disabled={accion.isPending}>Guardar ajustes</button>
        </form></section>
      {quitar && <Borrar que="rubro" ruta={`/salarios/rubros/${quitar.id}`} listo="Rubro borrado" cerrar={() => setQuitar(null)}>“{quitar.nombre}” no saldrá en los salarios nuevos. Los que ya registró no cambian.</Borrar>}
      {rubro && <Ventana titulo={rubro === 'nuevo' ? 'Nuevo rubro' : rubro.nombre} cerrar={() => setRubro(null)}><Formulario boton="Guardar" cerrar={() => setRubro(null)} ocupado={accion.isPending}
        inicial={(rubro === 'nuevo' ? { nombre: '', clase: 'deduccion', calculo: 'porcentaje', valor: 0, monto: 0, de_ley: false, orden: 100, activo: true } : { ...rubro, monto: aCentimos(rubro.valor) }) as Valores}
        campos={[
          { n: 'nombre', e: 'Nombre', t: 'texto', max: 80 }, { n: 'clase', e: 'Clase', t: 'segmento', op: [['ingreso', 'Ingreso'], ['deduccion', 'Deducción']], si: (v) => !v.es_base }, { n: 'calculo', e: 'Cálculo', t: 'segmento', op: [['porcentaje', 'Porcentaje'], ['fijo', 'Monto fijo']], si: (v) => !v.es_base },
          { n: 'valor', e: 'Porcentaje del bruto', t: 'numero', max: 100, si: (v) => v.calculo === 'porcentaje' }, { n: 'monto', e: 'Monto', t: 'monto', opcional: true, si: (v) => v.calculo === 'fijo' }, { n: 'de_ley', e: 'Es deducción de ley', t: 'si', si: (v) => v.clase === 'deduccion' }, { n: 'activo', e: 'Activo', t: 'si', si: (v) => !v.es_base }, { n: 'orden', e: 'Orden en la colilla', t: 'numero', max: 9999, paso: 1 },
        ]}
        guardar={(v) => accion.mutate({ ruta: rubro === 'nuevo' ? '/salarios/rubros' : `/salarios/rubros/${rubro.id}`, metodo: rubro === 'nuevo' ? 'POST' : 'PUT', listo: 'Rubro guardado', cuerpo: { ...(rubro === 'nuevo' && { empresa_id: d.id }), nombre: v.nombre, clase: v.clase, calculo: v.calculo, valor: v.calculo === 'fijo' ? Number(v.monto) / 100 : v.valor, de_ley: Boolean(v.de_ley), orden: v.orden, activo: v.activo } }, { onSuccess: () => setRubro(null) })} /></Ventana>}
    </div>
  );
}

export default function Salarios() {
  const { vista: p, id } = useParams();
  const vista = p === 'incentivos' || p === 'ajustes' || p === 'empresas' ? p : 'salarios';
  const navegar = useNavigate();
  const [q, setQ] = useSearchParams();
  const anio = q.get('anio') ?? hoy().slice(0, 4);
  const { data: r, error } = usar<Respuesta>(`/salarios?anio=${anio}`);
  const [nueva, setNueva] = useState(false);
  const [para, setPara] = useState<number | null>(null);
  const { forma } = usarPago();
  const [editar, setEditar] = useState<Salario | 'nuevo' | null>(null);
  const [inc, setInc] = useState<{ d: Datos; inc?: Incentivo } | null>(null);
  const [borrar, setBorrar] = useState<Salario | null>(null);
  if (!r) return <Carga error={error} />;
  const varias = r.empresas.length > 1;
  const elegida = r.empresas.find((e) => String(e.id) === q.get('empresa'));
  const de = elegida ? [elegida] : r.empresas;
  const una = elegida ?? r.empresas[0]; // los ajustes siempre son de una sola
  const nombreDe = (id: number) => r.empresas.find((e) => e.id === id)!;
  const anios = [...new Set([hoy().slice(0, 4), ...r.salarios.map((s) => String(s.anio))])].sort().reverse();
  const delAnio = r.salarios.filter((s) => String(s.anio) === anio);
  const lista = delAnio.filter((s) => !elegida || s.empresa_id === elegida.id);
  const ver = p === 'ver' ? r.salarios.find((s) => String(s.id) === id) : undefined;
  if (ver) return <><Colilla s={ver} empresa={nombreDe(ver.empresa_id)} editar={() => setEditar(ver)} />{editar && <EditorSalario d={deEmpresa(r, nombreDe(ver.empresa_id))} s={ver} cerrar={() => setEditar(null)} />}</>;
  const poner = (x: Record<string, string>) => setQ({ anio, ...(elegida && { empresa: String(elegida.id) }), ...x });
  const consulta = (e = elegida?.id) => `?anio=${anio}${e ? `&empresa=${e}` : ''}`;
  // El salario nuevo es de la empresa escogida o, si no, de la primera donde trabaja; en la ventana se puede cambiar.
  const activas = r.empresas.filter((e) => e.activo);
  const patrono = r.empresas.find((e) => e.id === para) ?? elegida ?? activas[0] ?? una;
  const nuevo = () => { setPara(null); if (una) setEditar('nuevo'); else setNueva(true); };
  return (
    <>
      <Encabezado titulo="Salarios">{vista === 'empresas' ? <button type="button" className="boton primario" onClick={() => setNueva(true)}><Plus size={18} aria-hidden />Agregar empresa</button> : una && (vista === 'incentivos' ? (!varias || elegida) && <button type="button" className="boton primario" onClick={() => setInc({ d: deEmpresa(r, una) })}><Plus size={18} aria-hidden />Nuevo incentivo</button> : <button type="button" className="boton primario" onClick={nuevo}><Plus size={18} aria-hidden />Nuevo salario</button>)}</Encabezado>
      <div className="barra-filtros"><Pestanas etiqueta="Sección" valor={vista} cambiar={(v) => navegar(`/salarios/${v}${consulta()}`)} opciones={[['salarios', 'Salarios'], ['incentivos', 'Aguinaldo y otros'], ['empresas', 'Empresas'], ['ajustes', 'Ajustes']]} />
        {varias && vista !== 'empresas' && <select aria-label="Empresa" value={vista === 'ajustes' ? una!.id : elegida?.id ?? ''} onChange={(e) => poner({ empresa: e.target.value })}>{vista !== 'ajustes' && <option value="">Todas las empresas</option>}{r.empresas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select>}
        {vista !== 'ajustes' && <select aria-label="Año" value={anio} onChange={(e) => poner({ anio: e.target.value })}>{anios.map((a) => <option key={a}>{a}</option>)}</select>}</div>
      {(vista === 'empresas' || !una) && <Empresas lista={r.empresas} neto={(e) => delAnio.filter((s) => s.empresa_id === e).reduce((t, s) => t + s.neto, 0)} abrir={(e) => navegar(`/salarios/salarios${consulta(e)}`)} />}
      {una && vista === 'salarios' && (lista.length === 0 ? <section className="panel"><Vacio titulo={`Sin salarios en ${anio}`} accion={<button type="button" className="boton primario" onClick={nuevo}>Registrar un salario</button>}>Caudal calcula las deducciones, la renta y las dos quincenas.</Vacio></section> : <>
        <section className="panel tres cifras"><div><small>Bruto del año</small><Dinero v={lista.reduce((t, s) => t + s.bruto, 0)} /></div><div><small>Deducciones</small><Dinero v={lista.reduce((t, s) => t + s.de_ley + s.voluntarias, 0)} /></div><div><small>Neto recibido</small><Dinero v={lista.reduce((t, s) => t + s.neto, 0)} /></div></section>
        <section className="panel"><ul className="lista">{lista.map((s) => <li key={s.id}><Link className="crece sin-estilo" to={`/salarios/ver/${s.id}?anio=${anio}`}><b>{nombreMes(mesIso(s), false)}</b>{varias && !elegida && <small>{nombreDe(s.empresa_id).nombre}</small>}<small>Bruto <Dinero v={s.bruto} />{r.en_plan.includes(`${mesIso(s)}:${s.empresa_id}`) && ', en el presupuesto'}</small></Link><span className="derecha"><Dinero v={s.neto} />{forma === 'quincenal' && <small><Dinero v={s.primera} /> + <Dinero v={s.segunda} /></small>}</span><Acciones nombre={`salario de ${nombreMes(mesIso(s))}`} editar={() => setEditar(s)} borrar={() => setBorrar(s)}><Link className="boton chico" to={`/salarios/ver/${s.id}?anio=${anio}`}>Ver colilla</Link></Acciones></li>)}</ul></section></>)}
      {una && vista === 'incentivos' && de.filter((e) => e.activo || elegida).map((e) => <section key={e.id} className="de-empresa">{varias && !elegida && <div className="panel-alto"><h2>{e.nombre}</h2><button type="button" className="boton chico" onClick={() => setInc({ d: deEmpresa(r, e) })}><Plus size={15} aria-hidden />Nuevo incentivo</button></div>}<div className="rejilla">{e.incentivos.map((i) => (
        <article key={i.id} className="panel" data-inactivo={!i.activo || undefined}><div className="panel-alto"><h2>{i.nombre}</h2><Acciones nombre={i.nombre} editar={() => setInc({ d: deEmpresa(r, e), inc: e.ajustes.incentivos.find((x) => x.id === i.id)! })} /></div>
          <p className="cifra media"><C v={i.neto} /></p><p className="suave">{!i.activo ? 'Inactivo' : <>Lleva {i.meses_con_salario} de {i.meses_total} meses con salario{i.meses_con_salario < i.meses_total && '; subirá al registrar los que faltan'}.</>}</p>
          <details><summary>Cómo se calcula</summary><table><tbody>{i.detalle.map((m) => <tr key={`${m.anio}${m.mes}`}><td>{nombreMes(mesIso(m))}</td><td className="num">{m.bruto ? <C v={m.bruto} /> : 'Sin salario'}</td></tr>)}</tbody><tfoot><tr><td>Bruto</td><td className="num"><C v={i.bruto} /></td></tr>{i.deducciones > 0 && <tr><td>Deducciones</td><td className="num"><C v={-i.deducciones} /></td></tr>}</tfoot></table></details></article>
      ))}</div>{e.sector === 'privada' && <small className="suave">El salario escolar no se da en empresas privadas.</small>}</section>)}
      {una && vista === 'ajustes' && <Ajustes key={una.id} d={deEmpresa(r, una)} />}
      {nueva && <EditorEmpresa cerrar={() => setNueva(false)} />}
      {borrar && <BorrarSalario s={borrar} cerrar={() => setBorrar(null)} />}
      {editar && editar !== 'nuevo' && <EditorSalario d={deEmpresa(r, nombreDe(editar.empresa_id))} s={editar} cerrar={() => setEditar(null)} />}
      {editar === 'nuevo' && patrono && <EditorSalario key={patrono.id} d={deEmpresa(r, patrono)} cerrar={() => setEditar(null)}
        escoger={varias && <div className="campo escoger-empresa"><label htmlFor="s-empresa">Empresa que le paga</label><select id="s-empresa" value={patrono.id} onChange={(e) => setPara(Number(e.target.value))}>{r.empresas.filter((e) => e.activo || e.id === patrono.id).map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></div>} />}
      {inc && <EditorIncentivo d={inc.d} inc={inc.inc} cerrar={() => setInc(null)} />}
    </>
  );
}
