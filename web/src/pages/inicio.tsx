import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, CalendarClock, ChevronRight, HandCoins, Handshake, Inbox, PiggyBank, Plus, ReceiptText, Scale, type LucideIcon } from 'lucide-react';
import { fechaCorta, hoy, nombreMes } from '../../../shared/fechas.ts';
import type { Moneda } from '../../../shared/dinero.ts';
import type { Partida } from '../../../shared/presupuesto.ts';
import { usar } from '../api.ts';
import type { Categoria, Cuenta, Movimiento, Tasa } from '../tipos.ts';
import type { DatosMes } from './plan.tsx';
import { EditorInicial, NuevoPresupuesto, RegistrarPartida } from './plan.tsx';
import { Barra, Carga, Dinero, Encabezado, enColones, IconoCategoria, Vacio } from '../ui/base.tsx';
import { Cauce } from '../ui/graficos.tsx';
import { Version } from '../ui/version.tsx';

interface Aviso { clave: string; tema: 'pago' | 'ahorro' | 'cobro' | 'gasto' | 'deuda' | 'salario'; grave: boolean; titulo: string; detalle: string; monto: number | null; moneda: Moneda; ruta: string }
const ICONO_AVISO: Record<Aviso['tema'], LucideIcon> = { pago: CalendarClock, ahorro: PiggyBank, cobro: Handshake, gasto: ReceiptText, deuda: Scale, salario: HandCoins };
const GRUPO: Record<Aviso['tema'], string> = { pago: 'Pagos', cobro: 'Le deben', deuda: 'Deudas', ahorro: 'Ahorros', gasto: 'Gastos', salario: 'Salario' };
const A_LA_VISTA = 2;
/** Un tipo de alerta con lo más importante debajo; el resto queda a un toque. */
function GrupoAvisos({ tema, avisos }: { tema: Aviso['tema']; avisos: Aviso[] }) {
  const [todos, setTodos] = useState(false);
  const I = ICONO_AVISO[tema];
  const graves = avisos.filter((a) => a.grave).length;
  const orden = avisos.toSorted((a, b) => Number(b.grave) - Number(a.grave));
  return (
    <section className="grupo-avisos" data-grave={graves > 0 || undefined}>
      <h3><span className="aviso-ficha" data-grave={graves > 0 || undefined} aria-hidden><I size={17} /></span><span className="crece">{GRUPO[tema]}</span><span className="estado" data-estado={graves ? 'atrasado' : undefined}>{graves && graves < avisos.length ? `${graves} de ${avisos.length} urgentes` : graves ? `${graves} ${graves === 1 ? 'urgente' : 'urgentes'}` : avisos.length}</span></h3>
      <ul className="lista">{orden.slice(0, todos ? undefined : A_LA_VISTA).map((a) => <li key={a.clave}><Link className="sin-estilo" to={a.ruta}><span className="crece"><b>{a.titulo}</b><small>{a.detalle}</small></span>{a.monto != null && <Dinero v={a.monto} m={a.moneda} />}<ChevronRight size={16} aria-hidden /></Link></li>)}</ul>
      {avisos.length > A_LA_VISTA && <button type="button" className="enlace" aria-expanded={todos} onClick={() => setTodos(!todos)}>{todos ? 'Ver menos' : `Ver ${avisos.length - A_LA_VISTA} más`}</button>}
    </section>
  );
}
function Atencion({ avisos }: { avisos: Aviso[] }) {
  if (avisos.length === 0) return null;
  // Primero los grupos que tienen algo urgente.
  const grupos = [...Map.groupBy(avisos, (a) => a.tema)].sort((a, b) => Number(b[1].some((x) => x.grave)) - Number(a[1].some((x) => x.grave)));
  return <section className="panel atencion"><h2>Necesita su atención</h2><div className="grupos-avisos">{grupos.map(([tema, l]) => <GrupoAvisos key={tema} tema={tema} avisos={l} />)}</div></section>;
}
interface Datos { avisos: Aviso[]; mes: DatosMes; por_aprobar: number; ahorrado: number; guardado: number; debe: number; le_deben: number }

export function Inicio({ nombre }: { nombre: string }) {
  const { data, error } = usar<Datos>('/inicio');
  const [crear, setCrear] = useState(false);
  const [registrar, setRegistrar] = useState<Partida | null>(null);
  const [inicial, setInicial] = useState(false);
  const cuentas = usar<Cuenta[]>('/cuentas');
  const tasas = usar<Tasa[]>('/tasas');
  const categorias = usar<Categoria[]>('/categorias');
  const recientes = usar<{ filas: Movimiento[] }>('/movimientos');
  if (!data) return <Carga error={error} />;
  const { mes, resumen: r, partidas, existe } = data.mes;
  const cierre = r.al_cierre;
  const dinero = (cuentas.data ?? []).filter((c) => c.activo && c.saldo != null);
  const enCuentas = dinero.filter((c) => c.tipo !== 'credito').reduce((t, c) => t + enColones(c.saldo!, c.moneda, tasas.data), 0);
  const enTarjetas = -dinero.filter((c) => c.tipo === 'credito').reduce((t, c) => t + enColones(c.saldo!, c.moneda, tasas.data), 0);
  const diarios = mes && existe && !data.mes.cerrado ? partidas.filter((p) => p.sobre) : [];
  const siguen = r.pendientes.filter((p) => !diarios.some((x) => x.id === p.partida_id));
  return (
    <>
      <Encabezado titulo={`Hola, ${nombre.split(' ')[0]}`} bajada={`Resumen de ${nombreMes(mes)}`}><Link className="boton" to={`/plan/${mes}`}>Ver presupuesto</Link></Encabezado>
      {data.por_aprobar > 0 && (
        <Link to="/por-aprobar" className="tira"><Inbox size={18} aria-hidden /><span><b>{data.por_aprobar} {data.por_aprobar === 1 ? 'compra' : 'compras'} por aprobar.</b> Llegaron desde Apple Wallet.</span><ArrowRight size={17} aria-hidden /></Link>
      )}
      <div className="kpis" data-impar>
        <div data-tono="heroe"><span className="rot">{cierre >= 0 ? 'Le quedarán al cierre del mes' : 'Le faltarán al cierre del mes'}</span><span className="valor"><Dinero v={Math.abs(cierre)} tono={cierre < 0 ? 'negativo' : undefined} /></span>{existe && <small>Empezó con <button type="button" className="enlace" onClick={() => setInicial(true)} aria-label="Cambiar el saldo inicial"><Dinero v={r.inicial} /></button></small>}</div>
        {dinero.length > 0 ? <Link to="/cuentas" data-tono="info"><span className="rot">En sus cuentas</span><span className="valor"><Dinero v={enCuentas} tono={enCuentas < 0 ? 'negativo' : undefined} /></span><small>{enTarjetas > 0 ? <>Debe <Dinero v={enTarjetas} /> en tarjetas</> : 'Sin deuda en tarjetas'}</small></Link>
          : <div data-tono="info"><span className="rot">En mano hoy</span><span className="valor"><Dinero v={r.en_mano} tono={r.en_mano < 0 ? 'negativo' : undefined} /></span><small>Lo que entró menos lo que salió</small></div>}
        <div data-tono="entra"><span className="rot">Por recibir</span><span className="valor"><Dinero v={r.por_recibir} /></span><small>Entró <Dinero v={r.real.ingresos} /></small></div>
        <div data-tono="sale"><span className="rot">Por pagar y ahorrar</span><span className="valor"><Dinero v={r.por_pagar} /></span><small>Salió <Dinero v={r.real.gastos + r.real.ahorros} /></small></div>
      </div>
      {diarios.length > 0 && <section className="panel"><div className="panel-alto"><h2>Gastos del día a día</h2><Link to={`/plan/${mes}`}>Ver presupuesto</Link></div>
        <ul className="lista diarios">{diarios.map((p) => { const queda = p.planeado - p.real; return (
          <li key={p.id}><IconoCategoria c={categorias.data?.find((c) => c.id === p.categoria_id)} /><div className="crece"><Link className="sin-estilo" to={`/plan/${mes}/${p.id}`}><b>{p.nombre}</b><small className={queda < 0 ? 'negativo' : undefined}>{queda < 0 ? 'Se pasó por ' : 'Le quedan '}<Dinero v={Math.abs(queda)} /> de <Dinero v={p.planeado} /></small></Link><Barra valor={p.real} total={p.planeado} tono={queda < 0 ? 'negativo' : 'primario'} /></div><button type="button" className="boton chico" onClick={() => setRegistrar(p)}><Plus size={14} aria-hidden />Anotar</button></li>); })}</ul></section>}
      <Atencion avisos={data.avisos} />
      {!existe ? (
        <section className="panel"><Vacio titulo={`Falta el presupuesto de ${nombreMes(mes)}`} accion={<button type="button" className="boton primario" onClick={() => setCrear(true)}>Crear presupuesto</button>}>Se arma solo con sus ingresos, gastos fijos, ahorros y deudas.</Vacio></section>
      ) : (
        <div className="dos">
          <section className="panel"><div className="panel-alto"><h2>Dinero disponible día por día</h2><span className="suave">Punteado: lo previsto</span></div><Cauce mes={mes} resumen={r} /></section>
          <section className="panel"><h2>Real contra presupuesto</h2>
            {([['Ingresos', r.real.ingresos, r.plan.ingresos, 'positivo'], ['Gastos', r.real.gastos, r.plan.gastos, r.real.gastos > r.plan.gastos ? 'negativo' : 'primario'], ['Ahorros', r.real.ahorros, r.plan.ahorros, 'positivo']] as const).map(([t, a, b, tono]) => (
              <div key={t} className="medida"><div><span>{t}</span><span><b><Dinero v={a} /></b> <small>de <Dinero v={b} /></small></span></div><Barra valor={a} total={b} tono={tono} /></div>
            ))}
            <dl className="cuenta"><div><dt><Link to="/ahorros">Ahorrado</Link></dt><dd><Dinero v={data.ahorrado} /></dd></div><div><dt><Link to="/guardado">Dinero guardado</Link></dt><dd><Dinero v={data.guardado} /></dd></div>{data.le_deben > 0 && <div><dt><Link to="/prestado">Le deben</Link></dt><dd><Dinero v={data.le_deben} /></dd></div>}<div><dt><Link to="/deudas">Deudas</Link></dt><dd><Dinero v={data.debe} /></dd></div></dl>
          </section>
        </div>
      )}
      <div className="dos">
        <section className="panel"><div className="panel-alto"><h2>Últimos movimientos</h2><Link to="/movimientos">Ver todos</Link></div>
          {!recientes.data ? <Carga error={recientes.error} /> : recientes.data.filas.length === 0 ? <Vacio titulo="Todavía no hay movimientos" /> : <ul className="lista">{recientes.data.filas.slice(0, 7).map((m) => { const c = categorias.data?.find((x) => x.id === m.categoria_id); return (
            <li key={m.id}><IconoCategoria c={c} /><Link className="crece sin-estilo" to={`/movimientos/${m.id}`}><b>{m.comercio || 'Sin descripción'}</b><small>{[fechaCorta(m.fecha), m.tipo === 'gasto' ? c?.nombre ?? 'Sin categoría' : m.tipo === 'ingreso' ? 'Ingreso' : 'Transferencia', cuentas.data?.find((x) => x.id === m.cuenta_id)?.nombre].filter(Boolean).join(', ')}</small></Link><Dinero v={m.tipo === 'gasto' ? -m.monto : m.monto} m={m.moneda} signo={m.tipo !== 'transferencia'} tono={m.tipo === 'ingreso' ? 'positivo' : undefined} /></li>); })}</ul>}
        </section>
        <section className="panel"><div className="panel-alto"><h2>Lo que sigue</h2><Link to="/pagos">Ver todo</Link></div>
          {siguen.length === 0 ? <Vacio titulo="Todo al día">No queda nada por recibir ni pagar.</Vacio> : <ul className="lista">{siguen.slice(0, 7).map((p) => {
            const partida = partidas.find((x) => x.id === p.partida_id)!;
            return (
              <li key={`${p.partida_id}${p.fecha}`}>
                <span className="dia" data-tono={p.atrasado ? 'aviso' : undefined}><b>{Number(p.fecha.slice(8))}</b>{p.atrasado ? 'atrasado' : p.fecha === hoy() ? 'hoy' : fechaCorta(p.fecha).split(' ')[1]}</span>
                <span className="crece"><b>{p.nombre}</b><small><Dinero v={p.tipo === 'ingreso' ? p.monto : -p.monto} signo tono={p.tipo === 'ingreso' ? 'positivo' : undefined} /></small></span>
                <button type="button" className="boton chico" onClick={() => setRegistrar(partida)}>{{ ingreso: 'Recibir', gasto: 'Pagar', deuda: 'Pagar', ahorro: 'Ahorrar' }[p.tipo]}</button>
              </li>
            );
          })}</ul>}
        </section>
      </div>
      <Version />
      {crear && <NuevoPresupuesto mes={mes} cerrar={() => setCrear(false)} />}
      {inicial && <EditorInicial mes={mes} actual={r.inicial} cerrar={() => setInicial(false)} />}
      {registrar && <RegistrarPartida p={registrar} mes={mes} cerrar={() => setRegistrar(null)} />}
    </>
  );
}
