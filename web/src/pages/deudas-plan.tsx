import { useState } from 'react';
import { proyectar } from '../../../shared/deudas.ts';
import { hoy, mesDe, nombreMes, sumarMeses } from '../../../shared/fechas.ts';
import { usarAccion } from '../api.ts';
import type { Deuda } from '../tipos.ts';
import { CampoMonto, Dinero, Formulario, Pestanas, Ventana } from '../ui/base.tsx';

const cuando = (p: { meses: number } | null) => (!p ? 'Sin fecha' : p.meses === 0 ? 'Queda cancelada' : nombreMes(sumarMeses(mesDe(hoy()), p.meses)));
const enTiempo = (n: number) => { const [a, m] = [Math.floor(n / 12), n % 12]; return [a && `${a} ${a === 1 ? 'año' : 'años'}`, m && `${m} ${m === 1 ? 'mes' : 'meses'}`].filter(Boolean).join(' y ') || 'Menos de un mes'; };

/** Cuánto se adelanta la deuda abonando aparte de la cuota, cada mes o una sola vez. */
export function PagarMasRapido({ d }: { d: Deuda }) {
  const accion = usarAccion();
  const [modo, setModo] = useState<'mes' | 'una'>('mes');
  const [monto, setMonto] = useState(d.extra);
  const [abonar, setAbonar] = useState(false);
  const igual = proyectar(d);
  const con = proyectar(d, modo === 'mes' ? monto : 0, modo === 'una' ? monto : 0);
  const abonado = d.pagos.filter((p) => p.extra && mesDe(p.fecha) === mesDe(hoy())).reduce((t, p) => t + p.monto, 0);
  const guardar = (extra: number, listo: string) => accion.mutate({ ruta: `/deudas/${d.id}`, metodo: 'PATCH', cuerpo: { extra }, listo });
  return (<>
    <section className="panel"><h2>Pagar más rápido</h2>
      <p className="suave">Vea cuánto se adelanta si abona algo aparte de la cuota. Todo ese abono baja la deuda.</p>
      {d.extra > 0 && <p className="nota-info">Su plan: <b><Dinero v={d.extra} m={d.moneda} /></b> extra cada mes. {abonado >= d.extra ? 'Este mes ya lo cumplió.' : <>Este mes le {abonado > 0 ? 'faltan' : 'toca abonar'} <b><Dinero v={d.extra - abonado} m={d.moneda} /></b>.</>}</p>}
      <div className="plan-extra">
        <Pestanas etiqueta="Cada cuánto abonaría" valor={modo} cambiar={setModo} opciones={[['mes', 'Cada mes'], ['una', 'Una sola vez']]} />
        <div className="campo"><label htmlFor="extra-monto">{modo === 'mes' ? 'Cuánto abonaría extra cada mes' : 'Cuánto abonaría ahora'}</label><CampoMonto id="extra-monto" valor={monto} cambiar={setMonto} moneda={d.moneda} /></div>
      </div>
      {monto > 0 && (!con ? <p className="nota-aviso">Con ese monto la deuda todavía no baja: no alcanza para el interés del mes.</p> : <>
        <dl className="deuda-datos" aria-live="polite">
          <div><dt>Terminaría</dt><dd className="mayuscula">{cuando(con)}</dd>{igual && <small>En vez de {cuando(igual)}</small>}</div>
          {igual && <div><dt>Se adelanta</dt><dd>{igual.meses === con.meses ? 'Menos de un mes' : enTiempo(igual.meses - con.meses)}</dd></div>}
          {igual && igual.costo > con.costo && <div><dt>{d.cargo ? 'Deja de pagar en intereses y pólizas' : 'Deja de pagar en intereses'}</dt><dd className="positivo"><Dinero v={igual.costo - con.costo} m={d.moneda} /></dd></div>}
        </dl>
        <p className="suave">Es un estimado{d.tasa_sabida ? '' : ' sin intereses, porque no indicó la tasa'}. Al abonar, pida que lo apliquen al principal y que le mantengan la cuota.</p></>)}
      <div className="acciones">
        {modo === 'mes' && monto > 0 && monto !== d.extra && <button type="button" className="boton" disabled={accion.isPending} onClick={() => guardar(monto, 'Plan guardado')}>Guardar como mi plan</button>}
        {modo === 'mes' && d.extra > 0 && <button type="button" className="boton" disabled={accion.isPending} onClick={() => { setMonto(0); guardar(0, 'Plan quitado'); }}>Quitar plan</button>}
        <button type="button" className="boton primario" onClick={() => setAbonar(true)}>Registrar abono extra</button>
      </div>
    </section>
      {abonar && <Ventana titulo="Abono extraordinario" cerrar={() => setAbonar(false)}>
        <Formulario boton="Registrar abono" cerrar={() => setAbonar(false)} ocupado={accion.isPending} inicial={{ monto: Math.min(monto, d.saldo), fecha: hoy(), interes: 0, nota: '', moneda: d.moneda }}
          campos={[{ n: 'monto', e: 'Cuánto abonó', t: 'monto', grande: true }, { n: 'fecha', e: 'Fecha', t: 'fecha', media: true }, { n: 'interes', e: 'De eso, a intereses', t: 'monto', media: true, opcional: true, ayuda: 'Solo si el recibo dice que le cobraron algo.' }, { n: 'nota', e: 'Nota', t: 'nota', opcional: true }]}
          extra={(v) => Number(v.monto) > 0 && <p className="suave">La deuda quedaría en <b><Dinero v={Math.max(0, d.saldo - Number(v.monto) + Number(v.interes))} m={d.moneda} /></b>. La cuota normal se sigue pagando igual.</p>}
          guardar={(v) => accion.mutate({ ruta: `/deudas/${d.id}/pagos`, cuerpo: { monto: v.monto, interes: v.interes, fecha: v.fecha, nota: v.nota, extra: true }, listo: 'Abono registrado' }, { onSuccess: () => { setAbonar(false); if (modo === 'una') setMonto(0); } })} />
      </Ventana>}
  </>);
}
