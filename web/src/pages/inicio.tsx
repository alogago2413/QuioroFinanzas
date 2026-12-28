import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Inbox } from 'lucide-react';
import { fechaCorta, hoy, nombreMes } from '../../../shared/fechas.ts';
import type { Partida } from '../../../shared/presupuesto.ts';
import { usar } from '../api.ts';
import type { Categoria, Cuenta, Movimiento, Tasa } from '../tipos.ts';
import type { DatosMes } from './plan.tsx';
import { EditorInicial, NuevoPresupuesto, RegistrarPartida } from './plan.tsx';
import { Barra, Carga, Dinero, Encabezado, enColones, IconoCategoria, Vacio } from '../ui/base.tsx';
import { Cauce } from '../ui/graficos.tsx';

interface Datos { mes: DatosMes; por_aprobar: number; ahorrado: number; guardado: number; debe: number; le_deben: number }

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
        <section className="panel"><div className="panel-alto"><h2>Lo que sigue</h2>{existe && <Link to={`/plan/${mes}`}>Ver todo</Link>}</div>
          {r.pendientes.length === 0 ? <Vacio titulo="Todo al día">No queda nada por recibir ni pagar.</Vacio> : <ul className="lista">{r.pendientes.slice(0, 7).map((p) => {
            const partida = partidas.find((x) => x.id === p.partida_id)!;
            return (
              <li key={`${p.partida_id}${p.fecha}`}>
                <span className="dia" data-tono={p.atrasado ? 'aviso' : undefined}><b>{Number(p.fecha.slice(8))}</b>{p.atrasado ? 'atrasado' : p.fecha === hoy() ? 'hoy' : fechaCorta(p.fecha).split(' ')[1]}</span>
                <span className="crece"><b>{p.nombre}</b><small><Dinero v={p.tipo === 'ingreso' ? p.monto : -p.monto} signo tono={p.tipo === 'ingreso' ? 'positivo' : undefined} /></small></span>
                {!partida.sobre && <button type="button" className="boton chico" onClick={() => setRegistrar(partida)}>{{ ingreso: 'Recibir', gasto: 'Pagar', deuda: 'Pagar', ahorro: 'Ahorrar' }[p.tipo]}</button>}
              </li>
            );
          })}</ul>}
        </section>
      </div>
      {crear && <NuevoPresupuesto mes={mes} cerrar={() => setCrear(false)} />}
      {inicial && <EditorInicial mes={mes} actual={r.inicial} cerrar={() => setInicial(false)} />}
      {registrar && <RegistrarPartida p={registrar} mes={mes} cerrar={() => setRegistrar(null)} />}
    </>
  );
}
