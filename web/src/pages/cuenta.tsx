import { useState } from 'react';
import { Download, LogOut, Mail } from 'lucide-react';
import { Link } from 'react-router';
import { fechaLarga, hoy } from '../../../shared/fechas.ts';
import { pedir, usar, usarAccion } from '../api.ts';
import type { Usuario } from '../tipos.ts';
import { avisar } from '../ui/avisos.ts';
import { CONFIRMAR } from './acceso.tsx';
import { Carga, Dinero, Encabezado, Formulario, Pestanas } from '../ui/base.tsx';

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
      <Encabezado titulo="Mi cuenta" bajada={usuario.correo}><button type="button" className="boton" onClick={() => void pedir('/acceso/salir', 'POST').finally(() => window.location.assign('/'))}><LogOut size={16} aria-hidden />Salir</button></Encabezado>
      <div className="dos">
        <div className="pila">
          <section className="panel"><h2>Datos</h2><Formulario key={usuario.correo} campos={[{ n: 'nombre', e: 'Nombre', t: 'texto', max: 80 }, { n: 'correo', e: 'Correo para entrar', t: 'correo', max: 200 }, { n: 'actual', e: 'Contraseña actual', t: 'clave', auto: 'current-password', max: 200, ayuda: 'Se pide para cambiar el correo. El nuevo se confirma con un enlace.', si: (v) => v.correo !== usuario.correo }]} inicial={{ nombre: usuario.nombre, correo: usuario.correo, actual: '' }} boton="Guardar" ocupado={accion.isPending} guardar={(v) => accion.mutate({ ruta: '/acceso/perfil', metodo: 'PUT', cuerpo: v }, { onSuccess: (r) => avisar((r.mensaje as string | undefined) ?? 'Datos actualizados') })} /></section>
          <section className="panel"><h2>Contraseña</h2><Formulario key={n} campos={[{ n: 'actual', e: 'Contraseña actual', t: 'clave', auto: 'current-password' }, { n: 'clave', e: 'Contraseña nueva', t: 'clave', auto: 'new-password', ayuda: 'Al menos 10 caracteres. Se cerrarán sus otras sesiones y le llegará un aviso por correo.' }, CONFIRMAR]} inicial={{ actual: '', clave: '', confirmar: '' }} boton="Cambiar contraseña" ocupado={accion.isPending} guardar={(v) => accion.mutate({ ruta: '/acceso/clave', metodo: 'PUT', cuerpo: v, listo: 'Contraseña cambiada' }, { onSuccess: () => setN(n + 1) })} /></section>
        </div>
        <div className="pila">
          {personal && <Recordatorios />}
          <section className="panel"><h2>Apariencia</h2><Pestanas etiqueta="Tema" valor={tema} cambiar={cambiarTema} opciones={[['auto', 'Automático'], ['claro', 'Claro'], ['oscuro', 'Oscuro']]} /></section>
          {personal && <section className="panel"><h2>Sus datos</h2><p className="suave">Puede llevarse toda su información cuando quiera.</p><div className="acciones"><a className="boton" href="/api/exportar"><Download size={16} aria-hidden />Todo (JSON)</a><a className="boton" href="/api/exportar/movimientos.csv"><Download size={16} aria-hidden />Movimientos (CSV)</a></div></section>}
        </div>
      </div>
    </>
  );
}
