import { useState, type ReactNode } from 'react';
import { Bell, Download, IdCard, KeyRound, LogOut, Mail, Settings, type LucideIcon } from 'lucide-react';
import { Link, NavLink, useParams } from 'react-router';
import { fechaLarga, hoy, mesDe, nombreMes } from '../../../shared/fechas.ts';
import { FORMAS, periodosDe, porSemanas, type FormaPago } from '../../../shared/periodos.ts';
import { TRABAJOS } from '../../../shared/trabajo.ts';
import { usar, usarAccion } from '../api.ts';
import type { Perfil, Tasa, Usuario } from '../tipos.ts';
import { avisar } from '../ui/avisos.ts';
import { salir } from '../marco.tsx';
import { Recorrido } from '../ui/recorrido.tsx';
import { CONFIRMAR } from './acceso.tsx';
import { Carga, Dinero, Encabezado, Formulario, opcionesMoneda, Pestanas } from '../ui/base.tsx';

interface Avisos { activo: boolean; dias: number; correo: string; configurado: boolean; pagos: { clave: string; nombre: string; detalle: string; fecha: string; monto: number | null; ruta: string }[] }
function Recordatorios() {
  const { data: d, error } = usar<Avisos>('/recordatorios');
  const accion = usarAccion();
  if (!d) return <section className="panel"><Carga error={error} /></section>;
  if (!d.configurado) return null; // sin correo de salida no hay nada que ofrecer
  return (
    <section className="panel" id="recordatorios"><div className="panel-alto"><h2>Recordatorios de pago</h2><button type="button" className="boton chico" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: '/recordatorios/prueba', listo: `Prueba enviada a ${d.correo}` })}><Mail size={14} aria-hidden />Enviar una prueba</button></div>
      <p className="suave">Le llega un correo a {d.correo} antes de cada pago y otro el día que vence.</p>
      <Formulario key={`${d.activo}-${d.dias}`} boton="Guardar" ocupado={accion.isPending} inicial={{ activo: d.activo, dias: d.dias }}
        campos={[{ n: 'activo', e: 'Recibir recordatorios', t: 'si' }, { n: 'dias', e: 'Con cuánta anticipación', t: 'lista', op: [[1, '1 día antes'], [2, '2 días antes'], [3, '3 días antes'], [5, '5 días antes'], [7, 'Una semana antes'], [15, '15 días antes']], si: (v) => Boolean(v.activo) }]}
        guardar={(v) => accion.mutate({ ruta: '/recordatorios', metodo: 'PUT', cuerpo: { activo: Boolean(v.activo), dias: Number(v.dias) }, listo: 'Recordatorios guardados' })} />
      {d.activo && <><h3>Lo que se le recordaría hoy</h3>{d.pagos.length === 0 ? <p className="suave">No tiene pagos cerca.</p> : <ul className="lista">{d.pagos.map((p) => <li key={p.clave}><Link className="crece sin-estilo" to={p.ruta}><b>{p.nombre}</b><small>{p.detalle}, {p.fecha < hoy() ? 'venció' : 'vence'} el {fechaLarga(p.fecha)}</small></Link>{p.monto != null && <Dinero v={p.monto} />}</li>)}</ul>}</>}
    </section>
  );
}

/** De aquí sale en cuántas partes se divide cada mes: el presupuesto, sus filtros y sus totales. */
function ComoLePagan() {
  const { data: d, error } = usar<Perfil>('/perfil');
  const accion = usarAccion();
  if (!d) return <section className="panel"><Carga error={error} /></section>;
  const mes = mesDe(hoy());
  return (
    <section className="panel" id="pago"><h2>¿Cada cuánto le pagan?</h2><p className="suave">Así se divide su presupuesto, con lo que entra, lo que sale y lo que le queda en cada parte del mes.</p>
      <Formulario key={`${d.pago.forma}${d.pago.fecha}`} boton="Guardar" ocupado={accion.isPending} inicial={{ forma: d.pago.forma, fecha: d.pago.fecha || hoy() }}
        campos={[{ n: 'forma', e: 'Forma de pago', t: 'segmento', op: FORMAS }, { n: 'fecha', e: 'Fecha de un pago', t: 'fecha', si: (v) => porSemanas(v.forma as FormaPago), ayuda: 'El último que recibió o el próximo. Los demás se calculan a partir de ese.' }]}
        extra={(v) => { const forma = v.forma as FormaPago; const l = periodosDe(mes, { forma, fecha: String(v.fecha) }); return <div className="nota-ok">{l.length === 1 ? 'El presupuesto se verá por mes completo, sin dividirlo.' : <><b>Así queda {nombreMes(mes, false)}:</b> {l.map((p) => `${p.nombre}, del ${p.desde} al ${p.hasta}`).join('; ')}.</>}</div>; }}
        guardar={(v) => accion.mutate({ ruta: '/perfil/pago', metodo: 'PUT', cuerpo: { forma: v.forma, fecha: porSemanas(v.forma as FormaPago) ? v.fecha : '' }, listo: 'Forma de pago guardada' })} />
      <p className="suave">Si la cambia, revise también sus <Link to="/catalogos/ingresos">ingresos fijos</Link>. Los presupuestos que ya creó se dividen de la forma nueva, sin cambiar sus líneas.</p>
    </section>
  );
}
function DatosPersonales({ usuario }: { usuario: Usuario }) {
  const { data: d, error } = usar<Perfil>('/perfil');
  const accion = usarAccion();
  if (!d) return <section className="panel"><Carga error={error} /></section>;
  const { moneda: _, pago: __, ...datos } = d;
  return (
    <section className="panel" id="datos"><h2>Datos personales</h2><p className="suave">Solo el nombre es obligatorio. Los demás se usan al hacer documentos de Dinero prestado.</p>
      <Formulario boton="Guardar datos" ocupado={accion.isPending} inicial={{ nombre: usuario.nombre, ...datos }}
        campos={[
          { n: 'nombre', e: 'Nombre completo', t: 'texto', max: 80 }, { n: 'trabajo', e: 'Dónde trabaja', t: 'texto', opcional: true, max: 120, sugerencias: TRABAJOS.map((t) => t.nombre), ayuda: 'Escójalo de la lista o escriba otro.' }, { n: 'cedula', e: 'Cédula', t: 'texto', opcional: true, media: true, max: 30 }, { n: 'telefono', e: 'Teléfono', t: 'texto', opcional: true, media: true, max: 30 },
          { n: 'direccion', e: 'Domicilio', t: 'texto', opcional: true, max: 200 }, { n: 'estado_civil', e: 'Estado civil', t: 'texto', opcional: true, media: true, max: 40 }, { n: 'ocupacion', e: 'Ocupación', t: 'texto', opcional: true, media: true, max: 80 },
          { n: 'lugar', e: 'Lugar donde firma', t: 'texto', opcional: true, max: 80, ayuda: 'Para el pagaré y el contrato.' },
          { n: 'como_pagar', e: 'Cómo le pueden pagar', t: 'nota', opcional: true, ayuda: 'Por ejemplo, su SINPE. Lo ven las personas a quienes les cobra.' },
        ]}
        guardar={(v) => accion.mutate({ ruta: '/perfil', metodo: 'PUT', cuerpo: v, listo: 'Datos guardados' })} />
    </section>
  );
}
function MonedaPrincipal() {
  const perfil = usar<Perfil>('/perfil');
  const tasas = usar<Tasa[]>('/tasas');
  const accion = usarAccion();
  if (!perfil.data || !tasas.data) return <section className="panel"><Carga error={perfil.error ?? tasas.error} /></section>;
  return (
    <section className="panel"><div className="panel-alto"><h2><label htmlFor="moneda-principal">Moneda principal</label></h2><Link className="suave" to="/monedas">Ver monedas</Link></div>
      <select id="moneda-principal" value={perfil.data.moneda} disabled={accion.isPending} onChange={(e) => accion.mutate({ ruta: '/perfil/moneda', metodo: 'PUT', cuerpo: { moneda: e.target.value }, listo: 'Moneda principal cambiada' })}>{opcionesMoneda(tasas.data, perfil.data.moneda).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
      <p className="suave">Con ella empieza cada movimiento nuevo, y se usa cuando Wallet no dice la moneda. Los presupuestos y totales se siguen viendo en colones.</p>
    </section>
  );
}

type Tema = 'auto' | 'claro' | 'oscuro';
function Apariencia() {
  const [tema, setTema] = useState<Tema>((localStorage.getItem('caudal-tema') as Tema | null) ?? 'auto');
  const cambiar = (t: Tema) => {
    setTema(t);
    if (t === 'auto') { localStorage.removeItem('caudal-tema'); delete document.documentElement.dataset.tema; } else { localStorage.setItem('caudal-tema', t); document.documentElement.dataset.tema = t; }
  };
  return <section className="panel"><h2>Apariencia</h2><p className="suave">Automático sigue los colores de su equipo.</p><Pestanas etiqueta="Tema" valor={tema} cambiar={cambiar} opciones={[['auto', 'Automático'], ['claro', 'Claro'], ['oscuro', 'Oscuro']]} /></section>;
}
function Correo({ usuario, personal }: { usuario: Usuario; personal: boolean }) {
  const accion = usarAccion();
  return (
    <section className="panel"><h2>{personal ? 'Correo para entrar' : 'Datos'}</h2>
      <Formulario key={usuario.correo} boton="Guardar" ocupado={accion.isPending} inicial={{ nombre: usuario.nombre, correo: usuario.correo, actual: '' }}
        campos={[{ n: 'nombre', e: 'Nombre', t: 'texto', max: 80, si: () => !personal }, { n: 'correo', e: 'Correo', t: 'correo', max: 200 },
          { n: 'actual', e: 'Contraseña actual', t: 'clave', auto: 'current-password', max: 200, ayuda: 'Se pide para cambiar el correo. El nuevo se confirma con un enlace.', si: (v) => v.correo !== usuario.correo }]}
        guardar={(v) => accion.mutate({ ruta: '/acceso/perfil', metodo: 'PUT', cuerpo: { ...v, nombre: personal ? usuario.nombre : v.nombre } }, { onSuccess: (r) => avisar((r.mensaje as string | undefined) ?? 'Datos actualizados') })} />
    </section>
  );
}
function Contrasena() {
  const accion = usarAccion();
  const [n, setN] = useState(0); // al cambiarla, el formulario vuelve a quedar vacío
  return (
    <section className="panel"><h2>Cambiar contraseña</h2>
      <Formulario key={n} boton="Cambiar contraseña" ocupado={accion.isPending} inicial={{ actual: '', clave: '', confirmar: '' }}
        campos={[{ n: 'actual', e: 'Contraseña actual', t: 'clave', auto: 'current-password' }, { n: 'clave', e: 'Contraseña nueva', t: 'clave', auto: 'new-password', ayuda: 'Al menos 10 caracteres. Se cerrarán sus otras sesiones y le llegará un aviso por correo.' }, CONFIRMAR]}
        guardar={(v) => accion.mutate({ ruta: '/acceso/clave', metodo: 'PUT', cuerpo: v, listo: 'Contraseña cambiada' }, { onSuccess: () => setN(n + 1) })} />
    </section>
  );
}
function Ayuda() {
  const [ver, setVer] = useState(false);
  return <section className="panel"><h2>Recorrido del sistema</h2><p className="suave">Qué hace cada parte de Caudal y por dónde empezar.</p><div className="acciones"><button type="button" className="boton" onClick={() => setVer(true)}>Ver el recorrido</button></div>{ver && <Recorrido cerrar={() => setVer(false)} />}</section>;
}

/** Una pestaña por tema, cada una con su dirección para poder enlazarla. */
export default function CuentaPagina({ usuario }: { usuario: Usuario }) {
  const personal = usuario.rol === 'usuario';
  const conAvisos = usar<Avisos>('/recordatorios', personal).data?.configurado;
  const secciones: [string, string, LucideIcon, ReactNode][] = [
    ['', 'Datos personales', IdCard, personal ? <><ComoLePagan /><DatosPersonales key={usuario.nombre} usuario={usuario} /></> : <Correo usuario={usuario} personal={false} />],
    ['acceso', personal ? 'Correo y contraseña' : 'Contraseña', KeyRound, <>{personal && <Correo usuario={usuario} personal />}<Contrasena /></>],
    ['configuracion', 'Configuración', Settings, <>{personal && <MonedaPrincipal />}<Apariencia />{personal && <Ayuda />}</>],
    ...(conAvisos ? [['recordatorios', 'Recordatorios', Bell, <Recordatorios />] as [string, string, LucideIcon, ReactNode]] : []),
    ...(personal ? [['informacion', 'Mi información', Download, <section className="panel"><h2>Llevarse su información</h2><p className="suave">Puede descargar todo cuando quiera.</p><div className="acciones"><a className="boton" href="/api/exportar"><Download size={16} aria-hidden />Todo (JSON)</a><a className="boton" href="/api/exportar/movimientos.csv"><Download size={16} aria-hidden />Movimientos (CSV)</a></div></section>] as [string, string, LucideIcon, ReactNode]] : []),
  ];
  const { seccion = '' } = useParams();
  const actual = secciones.find(([k]) => k === seccion) ?? secciones[0]!;
  return (
    <>
      <Encabezado titulo="Mi perfil" bajada={usuario.correo}><button type="button" className="boton texto-peligro" onClick={salir}><LogOut size={16} aria-hidden />Salir</button></Encabezado>
      <div className="perfil">
        <nav aria-label="Secciones del perfil">{secciones.map(([k, t, I]) => <NavLink key={k} end to={k ? `/cuenta/${k}` : '/cuenta'}><I size={17} aria-hidden />{t}</NavLink>)}</nav>
        <div className="pila" key={actual[0]}>{actual[3]}</div>
      </div>
    </>
  );
}
