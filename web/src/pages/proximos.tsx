import { useState } from 'react';
import { Link } from 'react-router';
import { diaDe, diasDelMes, fechaCorta, fechaEnMes, fechaLarga, hoy, mesDe, nombreMes, sumarDias } from '../../../shared/fechas.ts';
import type { Proximo, Proximos as Datos } from '../../../server/proximos.ts';
import { usar } from '../api.ts';
import type { DatosMes } from '../../../server/mes.ts';
import { Carga, Dinero, Encabezado, Pestanas, Vacio, Ventana } from '../ui/base.tsx';
import { RegistrarPartida } from './plan.tsx';

const TIPO: Record<Proximo['tipo'], string> = { ingreso: 'Ingreso', gasto: 'Gasto', deuda: 'Cuota de deuda', ahorro: 'Ahorro', tarjeta: 'Pago de tarjeta: sus compras ya están restadas' };
const VERBO: Record<Proximo['tipo'], string> = { ingreso: 'Recibir', gasto: 'Pagar', deuda: 'Pagar', ahorro: 'Ahorrar', tarjeta: '' };

function Registrar({ mes, id, cerrar }: { mes: string; id: number; cerrar: () => void }) {
  const { data, error } = usar<DatosMes>(`/meses/${mes}`);
  const p = data?.partidas.find((x) => x.id === id);
  return p ? <RegistrarPartida p={p} mes={mes} cerrar={cerrar} /> : <Ventana titulo="Registrar" cerrar={cerrar}><Carga error={error} /></Ventana>;
}

/** De lunes a domingo. Cada día dice si entra o sale dinero, y al tocarlo la lista muestra solo ese día. */
function Calendario({ mes, pagos, dia, escoger }: { mes: string; pagos: Proximo[]; dia: string; escoger: (d: string) => void }) {
  const antes = (new Date(`${mes}-01T12:00:00Z`).getUTCDay() + 6) % 7;
  const deFecha = Map.groupBy(pagos, (p) => p.fecha);
  return (
    <div className="mes-pagos" role="group" aria-label={`Calendario de ${nombreMes(mes)}`}>
      {['L', 'K', 'M', 'J', 'V', 'S', 'D'].map((d) => <small key={d} aria-hidden>{d}</small>)}
      {Array.from({ length: diasDelMes(mes) }, (_, i) => {
        const fecha = fechaEnMes(mes, i + 1);
        const suyos = deFecha.get(fecha) ?? [];
        const entra = suyos.some((p) => (p.monto ?? 0) > 0), sale = suyos.some((p) => (p.monto ?? -1) < 0);
        return <button key={fecha} type="button" style={i === 0 ? { gridColumnStart: antes + 1 } : undefined} disabled={!suyos.length} aria-pressed={dia === fecha} data-hoy={fecha === hoy() || undefined} data-atrasado={suyos.some((p) => p.atrasado) || undefined}
          aria-label={`${fechaLarga(fecha)}${suyos.length ? `: ${suyos.map((p) => p.nombre).join(', ')}` : ''}`} onClick={() => escoger(dia === fecha ? '' : fecha)}>{i + 1}<span aria-hidden>{entra && <i data-entra />}{sale && <i />}</span></button>;
      })}
    </div>
  );
}

export default function PagosQueVienen() {
  const { data, error } = usar<Datos>('/proximos');
  const [escogido, setMes] = useState('');
  const [dia, setDia] = useState('');
  const [registrar, setRegistrar] = useState<Proximo | null>(null);
  if (!data) return <Carga error={error} />;
  const { pagos, meses } = data;
  const mes = escogido || meses.find((m) => pagos.some((p) => mesDe(p.fecha) === m)) || meses[0]!;
  const delMes = pagos.filter((p) => mesDe(p.fecha) === mes);
  const lista = dia ? delMes.filter((p) => p.fecha === dia) : delMes;
  const treinta = pagos.filter((p) => p.fecha <= sumarDias(hoy(), 30));
  const suma = (l: Proximo[], signo: number) => l.reduce((t, p) => t + Math.max((p.monto ?? 0) * signo, 0), 0);
  const bajo = treinta.reduce<Proximo | null>((m, p) => (p.monto != null && p.saldo < (m?.saldo ?? data.en_mano) ? p : m), null);
  const minimo = bajo?.saldo ?? data.en_mano;
  return (
    <>
      <Encabezado titulo="Pagos que vienen" bajada="Qué debe pagar, cuándo, y cuánto le va quedando." />
      {pagos.length === 0 ? <section className="panel"><Vacio titulo="No hay pagos por venir" accion={<Link className="boton primario" to="/plan">Ir al presupuesto</Link>}>Aquí aparece lo que falta de su presupuesto, sus gastos fijos, sus deudas y sus tarjetas.</Vacio></section> : <>
        <section className="panel cifras-pagos" aria-label="Próximos 30 días">
          <div><small>Tiene hoy, según su presupuesto</small><b><Dinero v={data.en_mano} tono={data.en_mano < 0 ? 'negativo' : undefined} /></b></div>
          <div><small>Entra en 30 días</small><b><Dinero v={suma(treinta, 1)} tono="positivo" /></b></div>
          <div><small>Debe pagar en 30 días</small><b><Dinero v={suma(treinta, -1)} /></b></div>
          <div><small>{bajo ? `Lo menos que va a tener, el ${fechaCorta(bajo.fecha < hoy() ? hoy() : bajo.fecha)}` : 'Lo menos que va a tener'}</small><b><Dinero v={minimo} tono={minimo < 0 ? 'negativo' : undefined} /></b></div>
        </section>
        {minimo < 0 && bajo && <p className="nota-aviso">Con lo que tiene previsto, el dinero no alcanza para {bajo.nombre}: le faltarían <b><Dinero v={-minimo} /></b>. Puede moverlo de fecha o bajar algún gasto.</p>}
        <div className="barra-filtros"><Pestanas etiqueta="Mes" valor={mes} cambiar={(m) => { setMes(m); setDia(''); }} opciones={meses.map((m) => [m, nombreMes(m, false)])} />{dia && <button type="button" className="enlace" onClick={() => setDia('')}>Ver todo el mes</button>}</div>
        <div className="pagos">
          <section className="panel"><Calendario mes={mes} pagos={delMes} dia={dia} escoger={setDia} /><p className="suave leyenda-pagos"><i data-entra />Entra dinero <i />Hay que pagar</p></section>
          <section className="panel"><h2>{dia ? fechaLarga(dia) : nombreMes(mes)}</h2>
            {lista.length === 0 ? <Vacio titulo="Nada pendiente">En {nombreMes(mes, false)} no falta nada por pagar ni recibir.</Vacio> : <ul className="lista">{lista.map((p) => (
              <li key={p.clave}>
                <span className="dia" data-tono={p.atrasado ? 'aviso' : undefined}><b>{diaDe(p.fecha)}</b>{p.atrasado ? 'atrasado' : p.fecha === hoy() ? 'hoy' : fechaCorta(p.fecha).split(' ')[1]}</span>
                <span className="crece"><b>{p.ruta ? <Link className="sin-estilo" to={p.ruta}>{p.nombre}</Link> : p.nombre}</b><small>{p.sobre ? 'Lo que falta gastar' : TIPO[p.tipo]}</small></span>
                {p.monto != null && <span className="quedando"><b><Dinero v={p.monto} signo tono={p.monto > 0 ? 'positivo' : undefined} /></b><small>{p.saldo < 0 ? 'le faltan ' : 'le quedan '}<Dinero v={Math.abs(p.saldo)} tono={p.saldo < 0 ? 'negativo' : undefined} /></small></span>}
                {p.partida_id && <button type="button" className="boton chico" onClick={() => setRegistrar(p)}>{p.sobre ? 'Anotar' : VERBO[p.tipo]}</button>}
              </li>))}</ul>}
            {delMes.some((p) => p.previsto) && <p className="suave">{nombreMes(mes)} todavía no tiene presupuesto: esto sale de sus ingresos y gastos fijos. <Link to={`/plan/${mes}`}>Crearlo</Link></p>}
          </section>
        </div></>}
      {registrar?.partida_id && <Registrar mes={mesDe(registrar.fecha)} id={registrar.partida_id} cerrar={() => setRegistrar(null)} />}
    </>
  );
}
