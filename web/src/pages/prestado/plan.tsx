import { useState } from 'react';
import { Check, Layers } from 'lucide-react';
import { fechaCorta, fechaLarga } from '../../../../shared/fechas.ts';
import type { CuotaConEstado } from '../../../../shared/prestamos.ts';
import { Dinero } from '../../ui/base.tsx';
import type { Prestamo } from './datos.tsx';

const A_LA_VISTA = 6;
const ESTADO = { pagada: ['hecho', 'Pagada'], atrasada: ['atrasado', 'Atrasada'], parcial: ['parcial', 'Una parte'], pendiente: [undefined, 'Pendiente'] } as const;

/** Cada cuota con lo que se pagó, con cuáles abonos, y lo que le falta. */
export function PlanDePagos({ p, pagar, definir }: { p: Prestamo; pagar: (cuota: number) => void; definir: () => void }) {
  const [todas, setTodas] = useState(false);
  const { estado: e, moneda: m } = p;
  const pagadas = e.cuotas.filter((x) => x.estado === 'pagada');
  const faltan = e.cuotas.filter((x) => x.estado !== 'pagada');
  const antes = p.abonos.filter((a) => e.reparto[a.id]!.destino === 'antes');
  const fila = (x: CuotaConEstado) => {
    const [tono, texto] = ESTADO[x.estado];
    return (
      <li key={x.numero} data-estado={x.estado}>
        <span className="cuota-n" aria-hidden>{x.estado === 'pagada' ? <Check size={16} strokeWidth={3} /> : x.numero}</span>
        <div className="crece"><b>Cuota {x.numero} de {e.cuotas.length}</b><small>{x.estado === 'pagada' ? 'Era para el' : x.estado === 'atrasada' ? 'Venció el' : 'Vence el'} {fechaLarga(x.fecha)}{p.tasa > 0 && <>. Interés <Dinero v={x.interes} m={m} /></>}</small>
          {x.abonos.map((y) => { const a = p.abonos.find((z) => z.id === y.id)!; return <small key={y.id} className="cuota-abono">{e.reparto[y.id]!.destino === 'aparte' ? 'Rebajada con el abono aparte' : 'Pagó'} <Dinero v={y.monto} m={m} />{e.reparto[y.id]!.destino === 'aparte' ? ' del' : ' el'} {fechaCorta(a.fecha)}{a.medio && `, ${a.medio}`}</small>; })}</div>
        <span className="derecha"><Dinero v={x.pago} m={m} />{x.pagado > 0 && x.falta > 0 && <small>Faltan <Dinero v={x.falta} m={m} /></small>}<span className="estado" data-estado={tono}>{texto}</span></span>
        {x.falta > 0 && <button type="button" className="boton chico" onClick={() => pagar(x.numero)}>Registrar pago</button>}
      </li>
    );
  };
  if (!e.cuotas.length) return p.forma === 'libre' && e.total > 0 ? <section className="panel"><h2>Plan de pagos</h2><p className="suave">Este préstamo no tiene cuotas: cada pago solo baja la deuda. Si acuerdan fechas y montos, defina el plan para saber qué cuota le pagó y cuál le falta.</p><div className="acciones"><button type="button" className="boton primario" onClick={definir}>Definir las cuotas</button></div></section> : null;
  return (
    <section className="panel plan-pagos">
      <div className="panel-alto"><h2>Plan de pagos</h2><span className="suave">{pagadas.length} de {e.cuotas.length} pagadas</span></div>
      {antes.length > 0 && <p className="con-icono suave"><Layers size={17} aria-hidden /><span>Antes de este plan ya le había pagado <Dinero v={antes.reduce((t, a) => t + a.monto, 0)} m={m} /> en {antes.length} {antes.length === 1 ? 'abono' : 'abonos'}. Las cuotas reparten lo que faltaba. <button type="button" className="enlace" onClick={definir}>Contarlos como cuotas</button></span></p>}
      {pagadas.length > 0 && <details className="mas-detalles" open={faltan.length === 0 || pagadas.length <= 3}><summary>Cuotas pagadas ({pagadas.length})</summary><ul className="cuotas">{pagadas.map(fila)}</ul></details>}
      {faltan.length > 0 && <ul className="cuotas">{(todas ? faltan : faltan.slice(0, A_LA_VISTA)).map(fila)}</ul>}
      {!todas && faltan.length > A_LA_VISTA && <button type="button" className="boton" onClick={() => setTodas(true)}>Ver las {faltan.length} que faltan</button>}
    </section>
  );
}
