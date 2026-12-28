import { useEffect, useRef, useState } from 'react';
import { Mail, MessageCircle, Paperclip } from 'lucide-react';
import { diaDe, fechaLarga, diasDelMes, hoy, mesDe } from '../../../../shared/fechas.ts';
import { formatoDinero, type Moneda } from '../../../../shared/dinero.ts';
import { aBase64, CompartirPdf } from '../../ui/compartir-pdf.tsx';
import { FORMAS, armarCuotas, avisoTope, describirAbono, describirForma, estadoPrestamo, paraCubrir, primeraSugerida, revisarCondiciones, type Condiciones, type Forma } from '../../../../shared/prestamos.ts';
import { pedir, usar, usarAccion } from '../../api.ts';
import { usarMoneda } from '../../cobro.ts';
import type { Tasa } from '../../tipos.ts';
import { Borrar } from '../../ui/borrar.tsx';
import { Dinero, enColones, Formulario, Pestanas, Ventana, opcionesMoneda, type Campo, type Valores } from '../../ui/base.tsx';
import { AVISOS, INSISTIR, MEDIOS, cuandoLargo, enlaceWhatsApp, type Abono, type DatosPrestado, type Deudor, type Prestamo } from './datos.tsx';

const num = (x: unknown) => Number(x) || 0;
export const BorrarDeudor = ({ d, cerrar, borrado }: { d: Deudor; cerrar: () => void; borrado: () => void }) => <Borrar que="persona" ruta={`/prestamos/deudores/${d.id}`} listo="Persona borrada" cerrar={cerrar} despues={borrado}>Se borrarán los datos de “{d.nombre}”. No se puede deshacer. Si tiene préstamos no se puede borrar: ábrala con Editar y apague “Activa”.</Borrar>;
export function FormaDeudor({ d, cerrar, listo }: { d: Deudor | null; cerrar: () => void; listo?: (id: number) => void }) {
  const accion = usarAccion();
  return (
    <Ventana titulo={d ? 'Editar persona' : 'Nueva persona'} cerrar={cerrar}>
      <Formulario boton="Guardar" cerrar={cerrar} ocupado={accion.isPending}
        inicial={d ? { ...d, activo: Boolean(d.activo) } : { nombre: '', cedula: '', correo: '', telefono: '', direccion: '', estado_civil: '', ocupacion: '', nota: '', activo: true }}
        campos={[
          { n: 'nombre', e: 'Nombre completo', t: 'texto' }, { n: 'correo', e: 'Correo', t: 'correo', opcional: true, max: 200, ayuda: 'Ahí le llegan los recordatorios y comprobantes.' },
          { n: 'telefono', e: 'Teléfono', t: 'texto', opcional: true, media: true, max: 30 }, { n: 'cedula', e: 'Cédula', t: 'texto', opcional: true, media: true, max: 30 },
          { n: 'direccion', e: 'Domicilio', t: 'texto', opcional: true, max: 200 }, { n: 'estado_civil', e: 'Estado civil', t: 'texto', opcional: true, media: true, max: 40 }, { n: 'ocupacion', e: 'Ocupación', t: 'texto', opcional: true, media: true, max: 80 },
          { n: 'nota', e: 'Nota para usted', t: 'nota', opcional: true }, { n: 'activo', e: 'Activa', t: 'si', ayuda: 'Si la desactiva no se le envían recordatorios.', si: () => d !== null },
        ]}
        guardar={(v) => accion.mutate({ ruta: d ? `/prestamos/deudores/${d.id}` : '/prestamos/deudores', metodo: d ? 'PUT' : 'POST', cuerpo: v, listo: 'Persona guardada' }, { onSuccess: (r) => { cerrar(); if (!d) listo?.(r.id as number); } })} />
    </Ventana>
  );
}

const condiciones = (v: Valores): Condiciones => ({
  monto: num(v.monto), tasa: v.con_interes ? num(v.tasa) : 0, tasa_mora: v.con_interes ? num(v.tasa_mora) : 0, inicio: v.inicio as string, forma: v.forma as Forma, plan_desde: (v.plan_desde || v.inicio) as string,
  primera: v.forma === 'libre' ? '' : v.primera as string, cuotas: v.por === 'cuotas' ? num(v.cuotas) : 0, cuota: v.por === 'cuota' ? num(v.cuota) : 0, dia1: num(v.dia1) || 15, dia2: num(v.dia2) || 30, cada: num(v.cada),
});
const periodica = (v: Valores) => v.forma !== 'libre' && v.forma !== 'unico';

/** Cómo queda el préstamo con lo que se está escribiendo. */
function Resultado({ v, abonos, tasas }: { v: Valores; abonos: Abono[]; tasas: Tasa[] | undefined }) {
  const c = condiciones(v);
  const m = v.moneda as Moneda;
  if (!c.monto || !c.inicio) return null;
  const tope = avisoTope(m, enColones(c.monto, m, tasas), Math.max(c.tasa, c.tasa_mora), hoy());
  const problema = c.forma === 'libre' || (c.primera && (c.forma === 'unico' || c.cuota || c.cuotas)) ? revisarCondiciones(c, abonos) : null;
  const e = !problema && c.forma !== 'libre' && c.primera && armarCuotas(c)?.length ? estadoPrestamo(c, abonos, hoy()) : null;
  const [primera, ultima] = [e?.cuotas[0], e?.cuotas.at(-1)];
  const aPagar = e?.cuotas.reduce((t, x) => t + x.pago, 0) ?? 0;
  return <>
    {problema && <p className="nota-aviso">{problema}</p>}
    {tope && <p className="nota-aviso">{tope}</p>}
    {primera && ultima && e && <div className="nota-ok"><b>{e.cuotas.length === 1 ? <>Un pago de <Dinero v={primera.pago} m={m} />, el {cuandoLargo(primera.fecha).toLowerCase()}</> : <>{e.cuotas.length} pagos de <Dinero v={(e.cuotas[1] ?? primera).pago} m={m} /></>}</b>
      {e.cuotas.length > 1 && <p>{describirForma(c)}, desde el {cuandoLargo(primera.fecha).toLowerCase()} hasta el {cuandoLargo(ultima.fecha).toLowerCase()}.{ultima.pago !== (e.cuotas[1] ?? primera).pago && <> El último es de <Dinero v={ultima.pago} m={m} />.</>}</p>}
      {c.tasa > 0 && <p>En total pagaría <Dinero v={aPagar} m={m} />, de eso <Dinero v={e.interes_previsto} m={m} /> de intereses.</p>}</div>}
  </>;
}

/** Parte `todo`: préstamo nuevo. `datos` y `pago`: lo que se corrige después, por separado. */
export function FormaPrestamo({ parte, p, deudor, datos, cerrar, listo }: { parte: 'todo' | 'datos' | 'pago'; p?: Prestamo; deudor?: number; datos: DatosPrestado; cerrar: () => void; listo?: (id: number) => void }) {
  const accion = usarAccion();
  const tasas = usar<Tasa[]>('/tasas');
  const principal = usarMoneda();
  const abonos = p?.abonos ?? [];
  const creada = useRef(0); // si el préstamo se rechaza, al reintentar no se repite la persona
  const nueva = (v: Valores) => v.deudor_id === 'nueva';
  const conCorreo = (v: Valores) => (nueva(v) ? Boolean(v.correo_nuevo) : Boolean(datos.deudores.find((d) => d.id === v.deudor_id)?.correo));
  const inicial: Valores = p
    ? { ...p, sobre: p.plan_desde > p.inicio ? 'resto' : 'todo', con_interes: p.tasa > 0, tasa: p.tasa || '', tasa_mora: p.tasa_mora || '', por: p.cuotas ? 'cuotas' : 'cuota', cuotas: p.cuotas || '', cada: p.cada || '', recordar: Boolean(p.recordar), activo: Boolean(p.activo) }
    : { deudor_id: deudor ?? datos.deudores.find((d) => d.activo)?.id ?? 'nueva', nombre_nuevo: '', correo_nuevo: '', concepto: '', moneda: principal, monto: 0, inicio: hoy(), con_interes: false, tasa: '', tasa_mora: '', forma: 'libre', por: 'cuota', plan_desde: '', primera: '', cuotas: '', cuota: 0, dia1: 15, dia2: 30, cada: '', recordar: false, dias_aviso: 2, insistir: 7, nota: '', activo: true };
  const camposDatos: Campo[] = [
    { n: 'deudor_id', e: 'A quién le prestó', t: 'lista', op: [...datos.deudores.filter((d) => d.activo || d.id === p?.deudor_id).map((d): [number, string] => [d.id, d.nombre]), ...(p ? [] : [['nueva', 'Una persona nueva…'] as [string, string]])] },
    { n: 'nombre_nuevo', e: 'Nombre de la persona', t: 'texto', si: nueva }, { n: 'correo_nuevo', e: 'Correo de la persona', t: 'correo', opcional: true, max: 200, si: nueva },
    { n: 'concepto', e: 'Para qué fue', t: 'texto' }, { n: 'monto', e: 'Cuánto le prestó', t: 'monto', media: true }, { n: 'moneda', e: 'Moneda', t: 'lista', media: true, op: opcionesMoneda(tasas.data, principal, p?.moneda) }, { n: 'inicio', e: 'Fecha en que se lo dio', t: 'fecha' },
    { n: 'con_interes', e: 'Cobrar intereses', t: 'si', ayuda: 'Apagado: solo le devuelve lo que le prestó.' },
    { n: 'tasa', e: 'Interés anual (%)', t: 'numero', media: true, max: 200, si: (v) => Boolean(v.con_interes) }, { n: 'tasa_mora', e: 'Interés por atraso, anual (%)', t: 'numero', media: true, opcional: true, max: 200, si: (v) => Boolean(v.con_interes), ayuda: 'Sin él, lo atrasado sigue con el interés normal.' },
  ];
  const camposPago: Campo[] = [
    { n: 'forma', e: 'Cómo le va a pagar', t: 'lista', op: Object.entries(FORMAS) },
    { n: 'cada', e: 'Cada cuántos días', t: 'numero', max: 365, paso: 1, media: true, si: (v) => v.forma === 'dias' },
    { n: 'dia1', e: 'Primer día de pago', t: 'dia', media: true, si: (v) => v.forma === 'quincenal' }, { n: 'dia2', e: 'Segundo día de pago', t: 'dia', media: true, si: (v) => v.forma === 'quincenal' },
    { n: 'por', e: 'Definir por', t: 'segmento', op: [['cuota', 'Monto de cada pago'], ['cuotas', 'Cantidad de pagos']], si: periodica },
    { n: 'cuota', e: 'De cuánto es cada pago', t: 'monto', media: true, si: (v) => periodica(v) && v.por === 'cuota' }, { n: 'cuotas', e: 'En cuántos pagos', t: 'numero', max: 600, paso: 1, media: true, si: (v) => periodica(v) && v.por === 'cuotas' },
    { n: 'primera', e: 'Primer pago', t: 'fecha', media: true, si: (v) => v.forma !== 'libre' },
    { n: 'sobre', e: 'Las cuotas reparten', t: 'segmento', op: [['todo', 'Todo lo prestado'], ['resto', 'Lo que falta hoy']], si: (v) => parte === 'pago' && v.forma !== 'libre' && abonos.length > 0 },
    { n: 'plan_desde', e: 'Se calcula sobre lo que debía el', t: 'fecha', si: (v) => parte === 'pago' && v.forma !== 'libre' && v.sobre === 'resto' && abonos.length > 0, ayuda: 'Lo que pagó hasta ese día no cuenta como cuota.' },
    { n: 'recordar', e: 'Enviarle recordatorios por correo', t: 'si', si: (v) => v.forma !== 'libre' && conCorreo(v), ayuda: 'Le llegan solos, según las fechas de pago.' },
    { n: 'dias_aviso', e: 'Cuándo recordarle', t: 'lista', op: AVISOS, si: (v) => v.forma !== 'libre' && conCorreo(v) && Boolean(v.recordar) }, { n: 'insistir', e: 'Si se atrasa', t: 'lista', op: INSISTIR, si: (v) => v.forma !== 'libre' && conCorreo(v) && Boolean(v.recordar) },
  ];
  const nota: Campo = { n: 'nota', e: 'Nota para usted', t: 'nota', opcional: true };
  const campos = parte === 'todo' ? [...camposDatos, ...camposPago, nota] : parte === 'pago' ? camposPago : [...camposDatos, nota, { n: 'activo', e: 'Activo', t: 'si', ayuda: 'Desactívelo para dejar de cobrarlo sin perder el historial.' } as Campo];
  const alCambiar = (v: Valores, n: string): Valores => {
    const x = { ...v };
    if (!p && n === 'inicio') x.plan_desde = x.inicio;
    if (p && n === 'forma') { x.plan_desde = abonos.length && p.inicio <= hoy() ? hoy() : p.inicio; x.sobre = x.plan_desde === p.inicio ? 'todo' : 'resto'; }
    if (p && n === 'sobre') x.plan_desde = x.sobre === 'todo' ? p.inicio : hoy();
    if (n === 'primera' && x.forma === 'mensual' && x.primera) { const f = x.primera as string; if (diaDe(f) !== diasDelMes(mesDe(f)) || num(x.dia1) < diaDe(f)) x.dia1 = diaDe(f); }
    if (['forma', 'sobre', 'dia1', 'dia2', 'cada', 'inicio', 'plan_desde'].includes(n) && parte !== 'datos' && x.forma !== 'libre') {
      const desde = (x.plan_desde || x.inicio) as string;
      if (n === 'forma' && x.forma === 'mensual') x.dia1 = diaDe(desde);
      if (n === 'forma' && x.forma === 'quincenal') { x.dia1 = 15; x.dia2 = 30; }
      if (desde && num(x.dia1) && num(x.dia2)) x.primera = primeraSugerida({ forma: x.forma as Forma, plan_desde: desde, dia1: num(x.dia1), dia2: num(x.dia2), cada: num(x.cada) });
    }
    return x;
  };
  const guardar = async (v: Valores) => {
    let deudor_id = v.deudor_id as number;
    if (nueva(v)) {
      const persona = { nombre: v.nombre_nuevo, correo: v.correo_nuevo };
      try {
        if (creada.current) await accion.mutateAsync({ ruta: `/prestamos/deudores/${creada.current}`, metodo: 'PUT', cuerpo: persona });
        else creada.current = (await accion.mutateAsync({ ruta: '/prestamos/deudores', cuerpo: persona })).id as number;
      } catch { return; }
      deudor_id = creada.current;
    }
    const cuerpo = { ...condiciones(v), deudor_id, concepto: v.concepto, moneda: v.moneda, recordar: v.forma !== 'libre' && Boolean(v.recordar) && conCorreo(v), dias_aviso: num(v.dias_aviso), insistir: num(v.insistir), nota: v.nota, activo: Boolean(v.activo) };
    accion.mutate({ ruta: p ? `/prestamos/${p.id}` : '/prestamos', metodo: p ? 'PUT' : 'POST', cuerpo, listo: parte === 'pago' ? 'Forma de pago guardada' : 'Préstamo guardado' }, { onSuccess: (r) => { cerrar(); if (!p) listo?.(r.id as number); } });
  };
  return (
    <Ventana titulo={parte === 'todo' ? 'Nuevo préstamo' : parte === 'pago' ? 'Forma de pago' : 'Editar préstamo'} cerrar={cerrar}>
      <Formulario boton="Guardar" cerrar={cerrar} ocupado={accion.isPending} inicial={inicial} campos={campos} alCambiar={alCambiar} guardar={(v) => void guardar(v)}
        extra={(v) => <>{v.forma !== 'libre' && parte !== 'datos' && !conCorreo(v) && <p className="suave">Para enviarle recordatorios, agregue el correo de la persona.</p>}<Resultado v={v} abonos={abonos} tasas={tasas.data} /></>} />
    </Ventana>
  );
}

/** Registra un pago: se dice si es una cuota, y cuál, o un abono aparte. */
export function FormaAbono({ p, a, cuota = 0, deudor, cerrar, listo }: { p: Prestamo; a?: Abono; cuota?: number; deudor: Deudor; cerrar: () => void; listo?: (id: number) => void }) {
  const accion = usarAccion();
  const m = p.moneda;
  const otros = p.abonos.filter((x) => x.id !== a?.id);
  // Al corregir, las cuotas se ven como estaban sin ese pago.
  const sin = estadoPrestamo(p, otros, hoy());
  const conPlan = sin.cuotas.length > 1;
  const pendientes = sin.cuotas.filter((x) => x.estado !== 'pagada');
  const suya = a && p.estado.reparto[a.id];
  const primera = cuota || a?.cuota || (suya?.destino === 'plan' && suya.cuotas[0]?.numero) || pendientes[0]?.numero || 0;
  const antes = (v: Valores) => p.plan_desde > p.inicio && Boolean(v.fecha) && (v.fecha as string) <= p.plan_desde;
  const monto = !conPlan ? (sin.vencido ? Math.min(sin.al_dia, sin.total) : sin.proxima?.monto ?? 0) : paraCubrir(p, sin, primera);
  return (
    <Ventana titulo={a ? 'Corregir pago' : `Pago de ${deudor.nombre}`} cerrar={cerrar}>
      <Formulario boton={a ? 'Guardar' : 'Registrar pago'} cerrar={cerrar} ocupado={accion.isPending}
        inicial={{ es: a?.cuota === 0 ? 'aparte' : 'cuota', cuota: primera, monto: a?.monto ?? monto, fecha: a?.fecha ?? hoy(), medio: a?.medio ?? p.abonos[0]?.medio ?? '', nota: a?.nota ?? '', moneda: m }}
        alCambiar={(v, n) => (a || !conPlan || (n !== 'es' && n !== 'cuota') ? v : { ...v, monto: v.es === 'aparte' ? 0 : paraCubrir(p, sin, num(v.cuota)) })}
        campos={[
          { n: 'es', e: 'Este pago corresponde a', t: 'segmento', op: [['cuota', 'Una cuota'], ['aparte', 'Un abono aparte']], si: (v) => conPlan && !antes(v) },
          { n: 'cuota', e: 'Cuál cuota', t: 'lista', si: (v) => conPlan && v.es === 'cuota' && !antes(v), op: pendientes.map((x): [number, string] => [x.numero, `Cuota ${x.numero} de ${sin.cuotas.length}, ${fechaLarga(x.fecha)}: ${x.pagado ? 'faltan ' : ''}${formatoDinero(x.falta, m)}${x.estado === 'atrasada' ? ' (atrasada)' : ''}`]) },
          { n: 'monto', e: 'Cuánto le pagó', t: 'monto', grande: true }, { n: 'fecha', e: 'Fecha en que pagó', t: 'fecha', media: true }, { n: 'medio', e: 'Cómo le pagó', t: 'lista', opcional: true, media: true, op: [['', 'Sin indicar'], ...[...new Set([...MEDIOS, ...p.abonos.map((x) => x.medio)])].filter(Boolean).map((x): [string, string] => [x, x])] }, { n: 'nota', e: 'Nota', t: 'nota', opcional: true }]}
        extra={(v) => {
          if (!num(v.monto) || !v.fecha) return null;
          const id = a?.id ?? Number.MAX_SAFE_INTEGER;
          const s = estadoPrestamo(p, [...otros, { id, fecha: v.fecha as string, monto: num(v.monto), cuota: !conPlan ? null : v.es === 'aparte' ? 0 : num(v.cuota) }], hoy());
          const r = s.reparto[id]!;
          if (s.sobra) return <p className="nota-aviso">Es más de lo que debía a esa fecha.</p>;
          const elegidas = r.cuotas.map((x) => s.cuotas[x.numero - 1]!);
          return <div className="nota-ok">
            {r.destino === 'plan' && conPlan && elegidas.map((x) => <p key={x.numero}><b>Cuota {x.numero}:</b> {x.estado === 'pagada' ? 'queda pagada.' : <>le faltarán <Dinero v={x.falta} m={m} />.</>}</p>)}
            {r.destino === 'aparte' && s.total > 0 && <p>No paga la cuota que toca: baja la deuda y rebaja las últimas cuotas.{s.termina < sin.termina && <> Terminaría el {fechaLarga(s.termina)}.</>}</p>}
            {r.destino === 'antes' && <p>Es anterior al plan de pagos: baja la deuda, pero no cuenta como cuota.</p>}
            {p.tasa > 0 && <p>A intereses van <Dinero v={r.interes + r.mora} m={m} /> y <Dinero v={r.capital} m={m} /> bajan la deuda.</p>}
            <p>{s.total ? <>Le quedará debiendo <b><Dinero v={s.total} m={m} /></b>.</> : 'Con este pago termina de pagar.'}</p></div>;
        }}
        guardar={(v) => accion.mutate({ ruta: a ? `/prestamos/abonos/${a.id}` : `/prestamos/${p.id}/abonos`, metodo: a ? 'PUT' : 'POST', cuerpo: { monto: v.monto, fecha: v.fecha, cuota: !conPlan || antes(v) ? null : v.es === 'aparte' ? 0 : num(v.cuota) || null, medio: v.medio ?? '', nota: v.nota }, listo: a ? 'Pago corregido' : 'Pago registrado' },
          { onSuccess: (r) => { cerrar(); if (!a) listo?.(r.id as number); } })} />
    </Ventana>
  );
}

interface Vista { asunto: string; mensaje: string; html: string }
/** Siempre se ve cómo queda antes de enviarlo. El estado de cuenta lleva el PDF adjunto. */
export function EnviarCorreo({ d, prestamos, elegido, yo, tipo: inicial = 'recordatorio', correoListo, cerrar }: { d: Deudor; prestamos: Prestamo[]; elegido?: number; yo: string; tipo?: 'recordatorio' | 'estado'; correoListo: boolean; cerrar: () => void }) {
  const accion = usarAccion();
  const conCorreo = correoListo && Boolean(d.correo);
  const [tipo, setTipo] = useState(inicial);
  const [medio, setMedio] = useState<'correo' | 'whatsapp'>(conCorreo ? 'correo' : 'whatsapp');
  const [cual, setCual] = useState<number | null>(elegido ?? null);
  const [mensaje, setMensaje] = useState('');
  const [vista, setVista] = useState<Vista | null>(null);
  const [fallo, setFallo] = useState('');
  const [preparando, setPreparando] = useState(false);
  const [verPdf, setVerPdf] = useState(false);
  const cuerpo = { tipo, prestamo_id: cual, mensaje };
  const pdf = async () => (await import('../../pdf-prestamos.ts')).pdfEstadoCuenta(cual ? prestamos.filter((p) => p.id === cual) : prestamos, d, yo);
  useEffect(() => {
    let vivo = true;
    const reloj = setTimeout(() => {
      pedir<Vista>(`/prestamos/deudores/${d.id}/correo`, 'POST', { tipo, prestamo_id: cual, mensaje, enviar: false }).then((r) => { if (vivo) { setVista(r); setFallo(''); } }, (e: Error) => { if (vivo) setFallo(e.message); });
    }, 300);
    return () => { vivo = false; clearTimeout(reloj); };
  }, [d.id, tipo, cual, mensaje]);
  const enviar = async () => {
    setPreparando(true);
    try {
      const adjunto = tipo === 'estado' ? await aBase64(await pdf()) : '';
      accion.mutate({ ruta: `/prestamos/deudores/${d.id}/correo`, cuerpo: { ...cuerpo, pdf: adjunto, enviar: true }, listo: tipo === 'estado' ? `Estado de cuenta enviado a ${d.correo}` : `Recordatorio enviado a ${d.correo}` }, { onSuccess: cerrar });
    } catch (e) { console.error(e); setFallo('No se pudo preparar el PDF. Intente de nuevo.'); } finally { setPreparando(false); }
  };
  if (verPdf) return <CompartirPdf titulo={`Estado de cuenta de ${d.nombre}`} cerrar={() => setVerPdf(false)} preparar={pdf} />;
  return (
    <Ventana titulo={`Enviar a ${d.nombre}`} cerrar={cerrar} ancha>
      <div className="cuerpo campos">
        <Pestanas etiqueta="Qué enviar" valor={tipo} cambiar={setTipo} opciones={[['recordatorio', 'Recordatorio de pago'], ['estado', 'Estado de cuenta']]} />
        {prestamos.length > 1 && <div className="campo"><label htmlFor="correo-cual">Préstamos</label><select id="correo-cual" value={cual ?? ''} onChange={(e) => setCual(Number(e.target.value) || null)}><option value="">Todos los pendientes</option>{prestamos.map((p) => <option key={p.id} value={p.id}>{p.concepto}</option>)}</select></div>}
        <div className="campo"><label htmlFor="correo-mensaje">Mensaje suyo <i>(opcional)</i></label><textarea id="correo-mensaje" rows={2} maxLength={1000} value={mensaje} onChange={(e) => setMensaje(e.target.value)} /></div>
        {conCorreo && <Pestanas etiqueta="Ver cómo queda" valor={medio} cambiar={setMedio} opciones={[['correo', 'Por correo'], ['whatsapp', 'Por WhatsApp']]} />}
        {fallo ? <p className="nota-aviso">{fallo}</p> : vista && (medio === 'correo'
          ? <div className="vista-correo"><small>Para {d.correo}</small><b>{vista.asunto}</b>{tipo === 'estado' && <button type="button" className="boton chico" onClick={() => setVerPdf(true)}><Paperclip size={14} aria-hidden />Ver el PDF que va adjunto</button>}<iframe title="Así se verá el correo" sandbox="" srcDoc={vista.html} /></div>
          : <div className="vista-correo"><p>{vista.mensaje.split('*').map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t))}</p></div>)}
        {medio === 'whatsapp' && tipo === 'estado' && <small>WhatsApp no deja adjuntar el PDF desde aquí. <button type="button" className="enlace" onClick={() => setVerPdf(true)}>Abra el PDF</button> y use Compartir.</small>}
      </div>
      <footer><button type="button" className="boton" onClick={cerrar}>Cancelar</button>{medio === 'whatsapp' ? vista && !fallo && <a className="boton primario" href={enlaceWhatsApp(d.telefono, vista.mensaje)} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden />Abrir WhatsApp</a>
        : <button type="button" className="boton primario" disabled={accion.isPending || preparando || !vista || Boolean(fallo)} onClick={() => void enviar()}><Mail size={16} aria-hidden />{accion.isPending || preparando ? 'Enviando…' : 'Enviar por correo'}</button>}</footer>
    </Ventana>
  );
}

/** Comprobante de un abono: se ve aquí y se envía por correo con el PDF adjunto, por WhatsApp o descargado. */
export function Comprobante({ p, a, d, yo, correoListo, cerrar }: { p: Prestamo; a: Abono; d: Deudor; yo: string; correoListo: boolean; cerrar: () => void }) {
  const accion = usarAccion();
  const [enviado, setEnviado] = useState(false);
  const m = (v: number) => formatoDinero(v, p.moneda);
  const r = p.estado.reparto[a.id]!;
  const intereses = r.interes + r.mora;
  const mensaje = [`Hola, ${d.nombre.split(' ')[0]}. Ya recibí su abono de *${m(a.monto)}*. ¡Muchas gracias!`, '', `Fecha: ${fechaLarga(a.fecha)}`, `Préstamo: ${p.concepto}`, ...(r.destino === 'libre' ? [] : [`Corresponde a: ${describirAbono(p.estado, a.id)}`]), ...(intereses ? [`A intereses: ${m(intereses)}. A la deuda: ${m(r.capital)}`] : []), r.saldo ? `Le queda por pagar: *${m(r.saldo)}*` : 'Con este abono terminó de pagar.', '', yo].join('\n');
  const enviar = async (archivo: File) => accion.mutate({ ruta: `/prestamos/abonos/${a.id}/correo`, cuerpo: { pdf: await aBase64(archivo) }, listo: `Comprobante enviado a ${d.correo}` }, { onSuccess: () => setEnviado(true) });
  return (
    <CompartirPdf titulo={`Comprobante ${a.id} de ${d.nombre}`} ventana={`Comprobante n.º ${a.id}`} cerrar={cerrar} preparar={async () => (await import('../../pdf-prestamos.ts')).pdfComprobante(p, a, d, yo)}
      arriba={<p>{d.nombre} le pagó <b><Dinero v={a.monto} m={p.moneda} /></b> el {fechaLarga(a.fecha)}. {r.saldo ? <>Quedó debiendo <b><Dinero v={r.saldo} m={p.moneda} /></b>.</> : 'Terminó de pagar.'}{correoListo && !d.correo && ' Para enviarlo por correo, agregue la dirección en los datos de la persona.'}</p>}
      botones={(archivo) => <>
        <a className="boton" href={enlaceWhatsApp(d.telefono, mensaje)} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden />WhatsApp</a>
        {correoListo && d.correo && <button type="button" className="boton primario" title={`Enviar a ${d.correo}`} disabled={accion.isPending || enviado} onClick={() => void enviar(archivo)}><Mail size={16} aria-hidden />{accion.isPending ? 'Enviando…' : enviado ? 'Enviado' : 'Enviar por correo'}</button>}
      </>} />
  );
}
