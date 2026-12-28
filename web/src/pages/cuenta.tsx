import { useState } from 'react';
import { Download, LogOut, Mail } from 'lucide-react';
import { Link } from 'react-router';
import { fechaLarga, hoy } from '../../../shared/fechas.ts';
import { usar, usarAccion } from '../api.ts';
import type { Perfil, Tasa, Usuario } from '../tipos.ts';
import { avisar } from '../ui/avisos.ts';
import { salir } from '../marco.tsx';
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

function DatosPersonales({ usuario }: { usuario: Usuario }) {
  const { data: d, error } = usar<Perfil>('/perfil');
  const accion = usarAccion();
  if (!d) return <section className="panel"><Carga error={error} /></section>;
  const { moneda: _, ...datos } = d;
  return (
    <section className="panel" id="datos"><h2>Datos personales</h2><p className="suave">Solo el nombre es obligatorio. Los demás se usan al hacer documentos de Dinero prestado.</p>
      <Formulario boton="Guardar datos" ocupado={accion.isPending} inicial={{ nombre: usuario.nombre, ...datos }}
        campos={[
          { n: 'nombre', e: 'Nombre completo', t: 'texto', max: 80 }, { n: 'cedula', e: 'Cédula', t: 'texto', opcional: true, media: true, max: 30 }, { n: 'telefono', e: 'Teléfono', t: 'texto', opcional: true, media: true, max: 30 },
          { n: 'direccion', e: 'Domicilio', t: 'texto', opcional: true, max: 200 }, { n: 'estado_civil', e: 'Estado civil', t: 'texto', opcional: true, media: true, max: 40 }, { n: 'ocupacion', e: 'Ocupación', t: 'texto', opcional: true, media: true, max: 80 },
          { n: 'trabajo', e: 'Lugar de trabajo', t: 'texto', opcional: true, media: true, max: 120 }, { n: 'lugar', e: 'Lugar donde firma', t: 'texto', opcional: true, media: true, max: 80, ayuda: 'Para el pagaré y el contrato.' },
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
export default function CuentaPagina({ usuario }: { usuario: Usuario }) {
  const accion = usarAccion();
  const personal = usuario.rol === 'usuario';
  const [n, setN] = useState(0);
  const [tema, setTema] = useState<Tema>((localStorage.getItem('caudal-tema') as Tema | null) ?? 'auto');
  const cambiarTema = (t: Tema) => {
    setTema(t);
    if (t === 'auto') { localStorage.removeItem('caudal-tema'); delete document.documentElement.dataset.tema; } else { localStorage.setItem('caudal-tema', t); document.documentElement.dataset.tema = t; }
  };
  return (
    <>
      <Encabezado titulo="Mi perfil" bajada={usuario.correo}><button type="button" className="boton texto-peligro" onClick={salir}><LogOut size={16} aria-hidden />Salir</button></Encabezado>
      <div className="dos">
        <div className="pila">
          {personal && <DatosPersonales key={usuario.nombre} usuario={usuario} />}
          {personal && <MonedaPrincipal />}
          {personal && <Recordatorios />}
        </div>
        <div className="pila">
          <section className="panel"><h2>{personal ? 'Correo para entrar' : 'Datos'}</h2><Formulario key={usuario.correo} campos={[{ n: 'nombre', e: 'Nombre', t: 'texto', max: 80, si: () => !personal }, { n: 'correo', e: 'Correo', t: 'correo', max: 200 }, { n: 'actual', e: 'Contraseña actual', t: 'clave', auto: 'current-password', max: 200, ayuda: 'Se pide para cambiar el correo. El nuevo se confirma con un enlace.', si: (v) => v.correo !== usuario.correo }]} inicial={{ nombre: usuario.nombre, correo: usuario.correo, actual: '' }} boton="Guardar" ocupado={accion.isPending} guardar={(v) => accion.mutate({ ruta: '/acceso/perfil', metodo: 'PUT', cuerpo: { ...v, nombre: personal ? usuario.nombre : v.nombre } }, { onSuccess: (r) => avisar((r.mensaje as string | undefined) ?? 'Datos actualizados') })} /></section>
          <section className="panel"><h2>Contraseña</h2><Formulario key={n} campos={[{ n: 'actual', e: 'Contraseña actual', t: 'clave', auto: 'current-password' }, { n: 'clave', e: 'Contraseña nueva', t: 'clave', auto: 'new-password', ayuda: 'Al menos 10 caracteres. Se cerrarán sus otras sesiones y le llegará un aviso por correo.' }, CONFIRMAR]} inicial={{ actual: '', clave: '', confirmar: '' }} boton="Cambiar contraseña" ocupado={accion.isPending} guardar={(v) => accion.mutate({ ruta: '/acceso/clave', metodo: 'PUT', cuerpo: v, listo: 'Contraseña cambiada' }, { onSuccess: () => setN(n + 1) })} /></section>
          <section className="panel"><h2>Apariencia</h2><Pestanas etiqueta="Tema" valor={tema} cambiar={cambiarTema} opciones={[['auto', 'Automático'], ['claro', 'Claro'], ['oscuro', 'Oscuro']]} /></section>
          {personal && <section className="panel"><h2>Llevarse su información</h2><p className="suave">Puede descargar todo cuando quiera.</p><div className="acciones"><a className="boton" href="/api/exportar"><Download size={16} aria-hidden />Todo (JSON)</a><a className="boton" href="/api/exportar/movimientos.csv"><Download size={16} aria-hidden />Movimientos (CSV)</a></div></section>}
        </div>
      </div>
    </>
  );
}
