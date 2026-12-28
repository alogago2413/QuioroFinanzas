import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Bell, BellOff, ChevronLeft, FileText, IdCard, Mail, Pencil, Plus, Send, Trash2, UserPlus } from 'lucide-react';
import { fechaLarga, hoy, sumarDias } from '../../../../shared/fechas.ts';
import { describirForma } from '../../../../shared/prestamos.ts';
import { usar, usarAccion } from '../../api.ts';
import type { Estado, Tasa } from '../../tipos.ts';
import { Barra, Carga, Confirmar, Dinero, Encabezado, Vacio, Ventana } from '../../ui/base.tsx';
import { CompartirPdf } from '../../ui/compartir-pdf.tsx';
import { AVISOS, EstadoChip, INSISTIR, cuandoLargo, enColones, pendiente, type Abono, type DatosPrestado, type Deudor, type Prestamo } from './datos.tsx';
import { Comprobante, EnviarCorreo, FormaAbono, FormaDeudor, FormaPrestamo, MisDatos } from './formas.tsx';

const porcentaje = (p: Prestamo) => Math.round((1 - p.estado.saldo / p.monto) * 100);

export default function Prestado() {
  const { data, error } = usar<DatosPrestado>('/prestamos');
  const { que, id } = useParams();
  if (!data) return <Carga error={error} />;
  const prestamo = que === 'prestamo' ? data.prestamos.find((p) => String(p.id) === id) : undefined;
  if (prestamo) return <DetallePrestamo key={prestamo.id} p={prestamo} datos={data} />;
  const deudor = que === 'persona' ? data.deudores.find((d) => String(d.id) === id) : undefined;
  if (deudor) return <DetalleDeudor key={deudor.id} d={deudor} datos={data} />;
  return <General datos={data} />;
}

function General({ datos }: { datos: DatosPrestado }) {
  const tasas = usar<Tasa[]>('/tasas');
  const navegar = useNavigate();
  const [ventana, setVentana] = useState<'prestamo' | 'persona' | 'mios' | null>(null);
  const cerrar = () => setVentana(null);
  const { deudores, prestamos } = datos;
  const vivos = prestamos.filter(pendiente);
  const suma = (f: (p: Prestamo) => number, lista = vivos) => lista.reduce((t, p) => t + enColones(f(p), p.moneda, tasas.data), 0);
  const atrasado = suma((p) => p.estado.vencido && p.estado.al_dia);
  const siguiente = vivos.filter((p) => p.estado.proxima).sort((a, b) => a.estado.proxima!.fecha.localeCompare(b.estado.proxima!.fecha))[0];
  const saldo = (d: Deudor) => suma((p) => p.estado.total, vivos.filter((p) => p.deudor_id === d.id));
  const conSaldo = deudores.filter((d) => vivos.some((p) => p.deudor_id === d.id)).sort((a, b) => saldo(b) - saldo(a));
  const alDia = deudores.filter((d) => !conSaldo.includes(d));
  return (
    <>
      <Encabezado titulo="Dinero prestado" bajada="Lo que le deben, cuándo le pagan y los recordatorios que se envían.">
        <button type="button" className="boton" onClick={() => setVentana('mios')}><IdCard size={16} aria-hidden />Mis datos de cobro</button>
        <button type="button" className="boton" onClick={() => setVentana('persona')}><UserPlus size={16} aria-hidden />Nueva persona</button>
        <button type="button" className="boton primario" onClick={() => setVentana('prestamo')}><Plus size={17} aria-hidden />Nuevo préstamo</button>
      </Encabezado>
      {deudores.length === 0 ? <section className="panel"><Vacio titulo="No ha prestado dinero" accion={<button type="button" className="boton primario" onClick={() => setVentana('prestamo')}>Anotar un préstamo</button>}>Anote a quién le prestó, cuánto y cómo le va a pagar.</Vacio></section> : <>
        <div className="kpis">
          <div data-tono="heroe"><span className="rot">Le deben</span><span className="valor"><Dinero v={suma((p) => p.estado.total)} /></span><small>{conSaldo.length} {conSaldo.length === 1 ? 'persona' : 'personas'}, {vivos.length} {vivos.length === 1 ? 'préstamo' : 'préstamos'}</small></div>
          <div data-tono="entra"><span className="rot">Ya le pagaron</span><span className="valor"><Dinero v={suma((p) => p.estado.abonado)} /></span><small>De los préstamos pendientes</small></div>
          <div data-tono="sale"><span className="rot">Atrasado</span><span className="valor"><Dinero v={atrasado} /></span><small>{atrasado ? 'Para ponerse al día' : 'Nadie tiene atrasos'}</small></div>
          <div data-tono="info"><span className="rot">Próximo pago</span><span className="valor">{siguiente ? <Dinero v={siguiente.estado.proxima!.monto} m={siguiente.moneda} /> : 'Sin fecha'}</span><small>{siguiente ? `${deudores.find((d) => d.id === siguiente.deudor_id)?.nombre.split(' ')[0]}, ${cuandoLargo(siguiente.estado.proxima!.fecha).toLowerCase()}` : 'Defina la forma de pago de cada préstamo'}</small></div>
        </div>
        <div className="rejilla">{conSaldo.map((d) => (
          <section key={d.id} className="panel"><div className="panel-alto"><h2><Link to={`/prestado/persona/${d.id}`}>{d.nombre}</Link></h2></div>
            <p className="cifra media"><Dinero v={saldo(d)} /></p>
            <ul className="lista">{vivos.filter((p) => p.deudor_id === d.id).map((p) => <li key={p.id}><Link className="crece sin-estilo" to={`/prestado/prestamo/${p.id}`}><b>{p.concepto}</b><EstadoChip p={p} /></Link><Dinero v={p.estado.total} m={p.moneda} /></li>)}</ul>
          </section>))}</div>
        {alDia.length > 0 && <section className="panel"><h2>Sin deudas pendientes</h2><ul className="lista">{alDia.map((d) => <li key={d.id}><Link className="crece sin-estilo" to={`/prestado/persona/${d.id}`}><b>{d.nombre}</b><small>{prestamos.some((p) => p.deudor_id === d.id) ? 'Ya terminó de pagar' : 'Sin préstamos'}</small></Link></li>)}</ul></section>}
      </>}
      {ventana === 'prestamo' && <FormaPrestamo parte="todo" datos={datos} cerrar={cerrar} listo={(n) => navegar(`/prestado/prestamo/${n}`)} />}
      {ventana === 'persona' && <FormaDeudor d={null} cerrar={cerrar} listo={(n) => navegar(`/prestado/persona/${n}`)} />}
      {ventana === 'mios' && <MisDatos datos={datos} cerrar={cerrar} />}
    </>
  );
}

const TIPO_CORREO = { recordatorio: 'Recordatorio de pago', estado: 'Estado de cuenta', comprobante: 'Comprobante de abono' } as const;
function DetalleDeudor({ d, datos }: { d: Deudor; datos: DatosPrestado }) {
  const navegar = useNavigate();
  const tasas = usar<Tasa[]>('/tasas');
  const yo = usar<Estado>('/acceso/estado').data?.usuario?.nombre ?? '';
  const [ventana, setVentana] = useState<'editar' | 'prestamo' | 'correo' | 'pdf' | null>(null);
  const cerrar = () => setVentana(null);
  const suyos = datos.prestamos.filter((p) => p.deudor_id === d.id);
  const vivos = suyos.filter(pendiente);
  const correos = datos.correos.filter((x) => x.deudor_id === d.id);
  const suma = (f: (p: Prestamo) => number, lista: Prestamo[]) => lista.reduce((t, p) => t + enColones(f(p), p.moneda, tasas.data), 0);
  const ficha: [string, string][] = [['Correo', d.correo], ['Teléfono', d.telefono], ['Cédula', d.cedula], ['Domicilio', d.direccion], ['Estado civil', d.estado_civil], ['Ocupación', d.ocupacion], ['Nota', d.nota]];
  return (
    <>
      <Link to="/prestado" className="volver"><ChevronLeft size={16} aria-hidden />Dinero prestado</Link>
      <Encabezado titulo={d.nombre} bajada={d.activo ? undefined : 'Inactiva'}>
        <button type="button" className="boton" onClick={() => setVentana('editar')}><Pencil size={15} aria-hidden />Editar</button>
        {vivos.length > 0 && <button type="button" className="boton" onClick={() => setVentana('pdf')}><FileText size={16} aria-hidden />Estado de cuenta</button>}
        {vivos.length > 0 && <button type="button" className="boton" onClick={() => setVentana('correo')}><Mail size={16} aria-hidden />Enviar recordatorio</button>}
        <button type="button" className="boton primario" onClick={() => setVentana('prestamo')}><Plus size={17} aria-hidden />Nuevo préstamo</button>
      </Encabezado>
      <div className="kpis">
        <div data-tono="heroe"><span className="rot">Le debe</span><span className="valor"><Dinero v={suma((p) => p.estado.total, vivos)} /></span><small>{vivos.length} {vivos.length === 1 ? 'préstamo pendiente' : 'préstamos pendientes'}</small></div>
        <div data-tono="entra"><span className="rot">Le ha pagado</span><span className="valor"><Dinero v={suma((p) => p.estado.abonado, suyos)} /></span><small>En {suyos.reduce((t, p) => t + p.abonos.length, 0)} abonos</small></div>
        <div data-tono="sale"><span className="rot">Atrasado</span><span className="valor"><Dinero v={suma((p) => p.estado.vencido && p.estado.al_dia, vivos)} /></span></div>
      </div>
      <div className="dos">
        <section className="panel"><h2>Préstamos</h2>{suyos.length === 0 ? <p className="suave">Todavía no tiene préstamos.</p> : <ul className="lista">{suyos.map((p) => (
          <li key={p.id} data-inactivo={!p.activo || undefined}><Link className="crece sin-estilo" to={`/prestado/prestamo/${p.id}`}><b>{p.concepto}</b><small>Prestado el {fechaLarga(p.inicio)}: <Dinero v={p.monto} m={p.moneda} /></small><EstadoChip p={p} /></Link><Dinero v={p.estado.total} m={p.moneda} /></li>))}</ul>}</section>
        <div className="pila">
          <section className="panel"><h2>Datos</h2>{ficha.some(([, v]) => v) ? <dl className="datos">{ficha.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null}{!d.correo && <p className="suave">Sin correo registrado. <button type="button" className="enlace" onClick={() => setVentana('editar')}>Agregarlo</button> permite enviarle recordatorios.</p>}</section>
          {correos.length > 0 && <section className="panel"><h2>Correos enviados</h2><ul className="lista alta">{correos.map((x) => <li key={x.id}><span className="crece"><b>{TIPO_CORREO[x.tipo]}</b><small>{fechaLarga(hoy(new Date(x.creado)))}, a {x.para}</small></span></li>)}</ul></section>}
        </div>
      </div>
      {ventana === 'editar' && <FormaDeudor d={d} cerrar={cerrar} borrado={() => navegar('/prestado')} />}
      {ventana === 'prestamo' && <FormaPrestamo parte="todo" deudor={d.id} datos={datos} cerrar={cerrar} listo={(n) => navegar(`/prestado/prestamo/${n}`)} />}
      {ventana === 'correo' && <EnviarCorreo d={d} prestamos={vivos} correoListo={datos.correo_listo} cerrar={cerrar} />}
      {ventana === 'pdf' && <CompartirPdf titulo={`Estado de cuenta de ${d.nombre}`} cerrar={cerrar} preparar={async () => (await import('../../pdf-prestamos.ts')).pdfEstadoCuenta(vivos, d, yo)} />}
    </>
  );
}

type Documento = 'estado' | 'pagare' | 'contrato';
function DetallePrestamo({ p, datos }: { p: Prestamo; datos: DatosPrestado }) {
  const navegar = useNavigate();
  const accion = usarAccion();
  const yo = usar<Estado>('/acceso/estado').data?.usuario?.nombre ?? '';
  const d = datos.deudores.find((x) => x.id === p.deudor_id)!;
  const { estado: e, moneda: m } = p;
  const [ventana, setVentana] = useState<'abono' | 'datos' | 'pago' | 'correo' | 'documentos' | 'borrar' | 'persona' | 'mios' | null>(null);
  const [abono, setAbono] = useState<Abono | null>(null);
  const [quitar, setQuitar] = useState<Abono | null>(null);
  const [comprobante, setComprobante] = useState(0);
  const recibo = p.abonos.find((a) => a.id === comprobante);
  const [pdf, setPdf] = useState<{ titulo: string; preparar: () => Promise<Blob> } | null>(null);
  const cerrar = () => { setVentana(null); setAbono(null); };
  const falta = [...(datos.prestamista.cedula ? [] : ['su cédula']), ...(d.cedula ? [] : [`la cédula de ${d.nombre.split(' ')[0]}`])];
  const documento = (cual: Documento, titulo: string) => { cerrar(); setPdf({ titulo: `${titulo} ${p.concepto}`, preparar: async () => {
    const x = await import('../../pdf-prestamos.ts');
    return cual === 'estado' ? x.pdfEstadoCuenta([p], d, yo) : cual === 'pagare' ? x.pdfPagare(p, d, datos.prestamista, yo) : x.pdfContrato(p, d, datos.prestamista, yo);
  } }); };
  const aviso = e.proxima ? [sumarDias(e.proxima.fecha, -p.dias_aviso), e.proxima.fecha].find((f) => f > hoy()) : undefined;
  return (
    <>
      <Link to={`/prestado/persona/${d.id}`} className="volver"><ChevronLeft size={16} aria-hidden />{d.nombre}</Link>
      <Encabezado titulo={p.concepto} bajada={<>Prestado el {fechaLarga(p.inicio)} {p.activo ? <EstadoChip p={p} /> : <span className="estado">Inactivo</span>}</>}>
        <button type="button" className="boton" onClick={() => setVentana('datos')}><Pencil size={15} aria-hidden />Editar</button>
        <button type="button" className="boton" onClick={() => setVentana('documentos')}><FileText size={16} aria-hidden />Documentos</button>
        {e.total > 0 && <button type="button" className="boton" onClick={() => setVentana('correo')}><Mail size={16} aria-hidden />Enviar recordatorio</button>}
        {e.total > 0 && <button type="button" className="boton primario" onClick={() => setVentana('abono')}>Registrar abono</button>}
      </Encabezado>
      <div className="kpis">
        <div data-tono="heroe"><span className="rot">Le debe</span><span className="valor"><Dinero v={e.total} m={m} /></span><small>de <Dinero v={p.monto} m={m} /> prestados</small></div>
        <div data-tono="entra"><span className="rot">Le ha pagado</span><span className="valor"><Dinero v={e.abonado} m={m} /></span><Barra valor={p.monto - e.saldo} total={p.monto} tono="positivo" /><small>{porcentaje(p)} % de la deuda</small></div>
        {e.vencido > 0 && <div data-tono="sale"><span className="rot">Atrasado</span><span className="valor"><Dinero v={e.al_dia} m={m} /></span><small>Desde el {fechaLarga(e.atrasado_desde)}</small></div>}
        {e.total > 0 && <div data-tono="info"><span className="rot">Próximo pago</span><span className="valor">{e.proxima ? <Dinero v={e.proxima.monto} m={m} /> : 'Sin fecha'}</span><small>{e.proxima ? `${cuandoLargo(e.proxima.fecha)}${e.vencido ? ', con lo atrasado' : ''}` : e.vencido ? 'Ya pasaron todas las fechas' : 'Paga cuando pueda'}</small></div>}
        {p.tasa > 0 && e.total > 0 && <div data-tono="ahorro"><span className="rot">Intereses a hoy</span><span className="valor"><Dinero v={e.interes + e.mora} m={m} /></span><small>{e.mora > 0 ? <>De eso <Dinero v={e.mora} m={m} /> por atraso</> : `Al ${p.tasa.toLocaleString('es-CR')} % anual`}</small></div>}
      </div>
      <div className="dos">
        <section className="panel"><div className="panel-alto"><h2>Abonos</h2>{p.abonos.length > 0 && <span className="suave">{p.abonos.length} en total</span>}</div>
          {p.abonos.length === 0 ? <p className="suave">Todavía no ha pagado nada.</p> : <ul className="lista abonos">{p.abonos.map((a) => { const r = e.reparto[a.id]!; return (
            <li key={a.id}><span className="crece"><b>{fechaLarga(a.fecha)}</b><small>{p.tasa > 0 ? <>A intereses <Dinero v={r.interes + r.mora} m={m} />, a la deuda <Dinero v={r.capital} m={m} /></> : <>Quedó debiendo <Dinero v={r.saldo} m={m} /></>}{a.medio && `. ${a.medio}`}{a.nota && `. ${a.nota}`}</small></span><Dinero v={a.monto} m={m} />
              <span className="iconos"><button type="button" className="icono" aria-label={`Comprobante del ${fechaLarga(a.fecha)}`} title="Comprobante: correo, WhatsApp o PDF" onClick={() => setComprobante(a.id)}><Send size={16} /></button>
                <button type="button" className="icono" aria-label={`Corregir abono del ${fechaLarga(a.fecha)}`} title="Corregir" onClick={() => setAbono(a)}><Pencil size={15} /></button>
                <button type="button" className="icono" aria-label={`Borrar abono del ${fechaLarga(a.fecha)}`} title="Borrar" onClick={() => setQuitar(a)}><Trash2 size={16} /></button></span></li>); })}</ul>}
        </section>
        <div className="pila">
          <section className="panel"><div className="panel-alto"><h2>Forma de pago</h2>{e.total > 0 && <button type="button" className="boton chico" onClick={() => setVentana('pago')}>Cambiar</button>}</div>
            <dl className="datos"><div><dt>Cuándo paga</dt><dd>{describirForma(p)}</dd></div>
              {e.cuotas.length > 1 && <div><dt>Cada pago</dt><dd><Dinero v={(e.cuotas[1] ?? e.cuotas[0]!).pago} m={m} /></dd></div>}
              {e.cuotas.length > 1 && <div><dt>Termina</dt><dd>{fechaLarga(e.termina)}</dd></div>}
              {p.tasa > 0 && <div><dt>Interés</dt><dd>{p.tasa.toLocaleString('es-CR')} % anual{p.tasa_mora > 0 && `, y ${p.tasa_mora.toLocaleString('es-CR')} % por atraso`}</dd></div>}</dl>
            {e.total > 0 && (p.recordar && d.correo ? <p className="con-icono"><Bell size={17} aria-hidden /><span>Se le recuerda por correo {AVISOS.find(([n]) => n === p.dias_aviso)?.[1].toLowerCase() ?? `${p.dias_aviso} días antes`}.{p.insistir > 0 && ` Si se atrasa, ${(INSISTIR.find(([n]) => n === p.insistir)?.[1] ?? `cada ${p.insistir} días`).toLowerCase()}.`}{aviso && !e.vencido && ` El próximo sale el ${fechaLarga(aviso)}.`}</span></p>
              : <p className="con-icono suave"><BellOff size={17} aria-hidden /><span>Sin recordatorios. {p.forma === 'libre' ? 'Defina la forma de pago para enviarlos.' : d.correo ? 'Actívelos en Cambiar.' : <>Falta el correo de la persona. <button type="button" className="enlace" onClick={() => setVentana('persona')}>Agregarlo</button></>}</span></p>)}
          </section>
          {e.cuotas.length > 0 && <section className="panel"><div className="panel-alto"><h2>Pagos previstos</h2>{e.cuotas.length > 12 && <span className="suave">{e.cuotas.length} pagos</span>}</div><div className="tabla-caja tabla-alta"><table><thead><tr><th>Fecha</th><th className="num">Pago</th>{p.tasa > 0 && <th className="num">Interés</th>}<th /></tr></thead>
            <tbody>{e.cuotas.map((x) => <tr key={x.numero}><td>{fechaLarga(x.fecha)}</td><td className="num"><Dinero v={x.pago} m={m} /></td>{p.tasa > 0 && <td className="num"><Dinero v={x.interes} m={m} /></td>}<td className="num"><span className="estado" data-estado={{ pagada: 'hecho', atrasada: 'atrasado', parcial: 'parcial', pendiente: undefined }[x.estado]}>{{ pagada: 'Pagado', atrasada: 'Atrasado', parcial: 'Una parte', pendiente: 'Pendiente' }[x.estado]}</span></td></tr>)}</tbody></table></div></section>}
          {p.nota && <section className="panel"><h2>Nota</h2><p>{p.nota}</p></section>}
          <button type="button" className="boton texto-peligro" onClick={() => setVentana('borrar')}><Trash2 size={15} aria-hidden />Borrar préstamo</button>
        </div>
      </div>
      {ventana === 'abono' && <FormaAbono p={p} deudor={d} cerrar={cerrar} listo={setComprobante} />}
      {abono && <FormaAbono p={p} a={abono} deudor={d} cerrar={cerrar} />}
      {(ventana === 'datos' || ventana === 'pago') && <FormaPrestamo parte={ventana} p={p} datos={datos} cerrar={cerrar} />}
      {ventana === 'correo' && <EnviarCorreo d={d} prestamos={[p]} elegido={p.id} correoListo={datos.correo_listo} cerrar={cerrar} />}
      {ventana === 'persona' && <FormaDeudor d={d} cerrar={cerrar} borrado={() => navegar('/prestado')} />}
      {ventana === 'mios' && <MisDatos datos={datos} cerrar={cerrar} />}
      {ventana === 'documentos' && <Ventana titulo="Documentos" cerrar={cerrar}><div className="cuerpo opciones">
        <button type="button" className="boton primario" onClick={() => documento('estado', 'Estado de cuenta')}>Estado de cuenta</button>
        <button type="button" className="boton" disabled={falta.length > 0} onClick={() => documento('pagare', 'Pagaré')}>Pagaré para firmar</button>
        <button type="button" className="boton" disabled={falta.length > 0} onClick={() => documento('contrato', 'Contrato')}>Contrato para firmar</button>
        {falta.length > 0 ? <small>Para el pagaré y el contrato falta {falta.join(' y ')}. {!datos.prestamista.cedula && <button type="button" className="enlace" onClick={() => setVentana('mios')}>Completar mis datos</button>} {!d.cedula && <button type="button" className="enlace" onClick={() => setVentana('persona')}>Completar los de la persona</button>}</small> : <small>El pagaré y el contrato son modelos generales. Pida a un abogado que los revise antes de firmarlos.</small>}
      </div></Ventana>}
      {ventana === 'borrar' && <Confirmar titulo="Borrar préstamo" boton="Borrar" cerrar={cerrar} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/prestamos/${p.id}`, metodo: 'DELETE', listo: 'Préstamo borrado' }, { onSuccess: () => navegar(`/prestado/persona/${d.id}`) })}><p>Se borrará “{p.concepto}” con sus {p.abonos.length} abonos. No se puede deshacer.</p></Confirmar>}
      {quitar && <Confirmar titulo="Borrar abono" boton="Borrar" cerrar={() => setQuitar(null)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/prestamos/abonos/${quitar.id}`, metodo: 'DELETE', listo: 'Abono borrado' }, { onSettled: () => setQuitar(null) })}><p>Se borrará el abono de <Dinero v={quitar.monto} m={m} /> del {fechaLarga(quitar.fecha)} y la deuda vuelve a subir.</p></Confirmar>}
      {recibo && <Comprobante key={recibo.id} p={p} a={recibo} d={d} yo={yo} correoListo={datos.correo_listo} cerrar={() => setComprobante(0)} />}
      {pdf && <CompartirPdf titulo={pdf.titulo} preparar={pdf.preparar} cerrar={() => setPdf(null)} />}
    </>
  );
}
