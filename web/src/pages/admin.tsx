import { useState } from 'react';
import { Copy, Plus } from 'lucide-react';
import { usar, usarAccion } from '../api.ts';
import { avisar } from '../ui/avisos.ts';
import { Carga, Encabezado, Formulario, Pestanas, Ventana } from '../ui/base.tsx';
import { Version } from '../ui/version.tsx';

interface Persona { id: number; correo: string; nombre: string; rol: 'usuario' | 'superadmin'; estado: 'pendiente' | 'activo' | 'bloqueado'; creado: string; ultimo_ingreso: string | null; en_uso: number }
interface Panel { registro: 'abierto' | 'cerrado'; atajo: string; usuarios: Persona[] }
const ESTADOS = { activo: 'Activa', pendiente: 'Sin confirmar', bloqueado: 'Bloqueada' } as const;
const sinTildes = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const f = (x: string | null) => (x ? new Date(x).toLocaleString('es-CR', { dateStyle: 'medium', timeStyle: 'short' }) : 'Nunca');

export default function Admin({ yo }: { yo: number }) {
  const { data, error } = usar<Panel>('/admin');
  const accion = usarAccion();
  const [persona, setPersona] = useState<Persona | null>(null);
  const [borrar, setBorrar] = useState(false);
  const [enlace, setEnlace] = useState('');
  const [nueva, setNueva] = useState(false);
  const [editar, setEditar] = useState(false);
  const [filtro, setFiltro] = useState<'todas' | Persona['estado']>('todas');
  const [busca, setBusca] = useState('');
  if (!data) return <Carga error={error} />;
  const cerrar = () => { setPersona(null); setBorrar(false); setEnlace(''); setNueva(false); setEditar(false); };
  const enlaceDe = (token: unknown) => `${window.location.origin}/restablecer#${token as string}`;
  const verEnlace = <div className="nota-ok"><p>Envíele este enlace para que ponga su contraseña. Sirve una vez y vence en 24 horas.</p><div className="copiar"><code>{enlace}</code><button type="button" className="icono" aria-label="Copiar enlace" onClick={() => navigator.clipboard.writeText(enlace).then(() => avisar('Copiado'), () => avisar('No se pudo copiar.', 'error'))}><Copy size={17} /></button></div></div>;
  const cambiar = (u: Persona, cuerpo: object, listo: string) => accion.mutate({ ruta: `/admin/usuarios/${u.id}`, metodo: 'PUT', cuerpo, listo }, { onSuccess: cerrar });
  const cuantas = (e: Persona['estado']) => data.usuarios.filter((u) => u.estado === e).length;
  const ultimos30 = data.usuarios.filter((u) => Date.now() - Date.parse(u.creado) < 30 * 86_400_000).length;
  const visibles = data.usuarios.filter((u) => (filtro === 'todas' || u.estado === filtro) && sinTildes(`${u.nombre} ${u.correo}`).includes(sinTildes(busca.trim())));
  return (
    <>
      <Encabezado titulo="Personas" bajada="Gestiona quién entra. Los montos y movimientos de cada persona son privados y no se ven aquí."><button type="button" className="boton primario" onClick={() => setNueva(true)}><Plus size={17} aria-hidden />Crear usuario</button></Encabezado>
      <div className="kpis">
        <div data-tono="heroe"><span className="rot">Personas registradas</span><span className="valor">{data.usuarios.length}</span><small>{ultimos30} en los últimos 30 días</small></div>
        <div data-tono="entra"><span className="rot">Activas</span><span className="valor">{cuantas('activo')}</span><small>{data.usuarios.filter((u) => u.en_uso).length} usando el sistema ahora</small></div>
        <div data-tono="sale"><span className="rot">Bloqueadas</span><span className="valor">{cuantas('bloqueado')}</span></div>
      </div>
      <section className="panel"><div className="panel-alto"><h2>Personas registradas</h2><input type="search" className="buscar-persona" aria-label="Buscar por nombre o correo" placeholder="Buscar por nombre o correo" value={busca} onChange={(e) => setBusca(e.target.value)} /></div>
        <Pestanas etiqueta="Mostrar" valor={filtro} cambiar={setFiltro} opciones={[['todas', 'Todas'], ['activo', 'Activas'], ['bloqueado', 'Bloqueadas']]} />
        {visibles.length === 0 ? <p className="suave">Nadie coincide con esta búsqueda.</p> : <ul className="personas">
          <li className="personas-cab" aria-hidden><span>Persona</span><span>Se registró</span><span>Último ingreso</span><span>Estado</span><span /></li>
          {visibles.map((u) => <li key={u.id}><span><b>{u.nombre}</b><small>{u.correo}</small>{u.rol === 'superadmin' && <small>Superadministrador</small>}</span><span data-rot="Se registró">{f(u.creado)}</span><span data-rot="Último ingreso">{u.en_uso ? 'En uso ahora' : f(u.ultimo_ingreso)}</span><span><span className="estado" data-estado={{ activo: 'hecho', pendiente: 'pendiente', bloqueado: 'excedido' }[u.estado]}>{ESTADOS[u.estado]}</span></span><span>{u.id !== yo && <button type="button" className="boton chico" onClick={() => setPersona(u)}>Gestionar</button>}</span></li>)}
        </ul>}</section>
      <section className="panel"><h2>Registro de personas nuevas</h2><label className="interruptor"><input type="checkbox" checked={data.registro === 'abierto'} disabled={accion.isPending} onChange={(e) => accion.mutate({ ruta: '/admin/registro', metodo: 'PUT', cuerpo: { modo: e.target.checked ? 'abierto' : 'cerrado' }, listo: e.target.checked ? 'Registro abierto' : 'Registro cerrado' })} /><span><b>Permitir cuentas nuevas</b><small>Cada persona entra apenas confirma su correo. Apáguelo para que nadie más se registre.</small></span></label></section>
      <section className="panel guia"><h2>Atajo para iPhone</h2><p className="suave">Pegue el enlace de iCloud de un atajo ya armado y en Conectar iPhone cada persona lo agrega con un botón. Se prepara una sola vez, en un iPhone con iOS 27.</p>
        <p className="nota-aviso">No comparta el atajo con su llave escrita: quien lo descargue podría anotar compras en su cuenta.</p>
        <details><summary>Cómo prepararlo</summary><ol>
          <li>En <b>Atajos</b>, duplique el que ya le funciona y trabaje sobre la copia.</li>
          <li>Debajo del primer bloque agregue una acción <b>Texto</b>, vacía.</li>
          <li>En el encabezado Authorization borre su llave. Deje <b>Bearer</b>, un espacio y la variable de ese Texto.</li>
          <li>En los ajustes del atajo abra <b>Configuración</b>, agregue una pregunta para ese Texto que diga “Pegue su llave de Caudal” y deje la respuesta vacía.</li>
          <li>Revise que su llave no quede en ninguna parte. Toque <b>Compartir</b>, <b>Copiar enlace de iCloud</b>, y péguelo aquí.</li>
          <li>Pruébelo en otro iPhone antes de avisarle a la gente.</li></ol></details>
        <Formulario key={data.atajo} boton="Guardar" ocupado={accion.isPending} inicial={{ enlace: data.atajo }} campos={[{ n: 'enlace', e: 'Enlace de iCloud', t: 'texto', max: 200, opcional: true }]} guardar={(v) => accion.mutate({ ruta: '/admin/atajo', metodo: 'PUT', cuerpo: { enlace: v.enlace }, listo: v.enlace ? 'Atajo guardado' : 'Atajo quitado' })} /></section>
      <Version />
      {nueva && <Ventana titulo="Crear usuario" cerrar={cerrar}>{enlace ? <><div className="cuerpo">{verEnlace}</div><footer><button type="button" className="boton primario" onClick={cerrar}>Listo</button></footer></> : <Formulario boton="Crear" cerrar={cerrar} ocupado={accion.isPending} inicial={{ nombre: '', correo: '', rol: 'usuario' }}
        campos={[{ n: 'nombre', e: 'Nombre', t: 'texto', max: 80 }, { n: 'correo', e: 'Correo', t: 'correo', max: 200 }, { n: 'rol', e: 'Tipo de cuenta', t: 'segmento', op: [['usuario', 'Personal'], ['superadmin', 'Administración']], ayuda: 'La personal lleva su propio presupuesto y empieza en blanco. La de administración solo gestiona cuentas.' }]}
        guardar={(v) => accion.mutate({ ruta: '/admin/usuarios', cuerpo: v, listo: 'Cuenta creada' }, { onSuccess: (r) => setEnlace(enlaceDe(r.token)) })} />}</Ventana>}
      {persona && <Ventana titulo={persona.nombre} cerrar={cerrar}>{editar ? (
        <Formulario boton="Guardar" cerrar={cerrar} ocupado={accion.isPending} inicial={{ nombre: persona.nombre, correo: persona.correo }} campos={[{ n: 'nombre', e: 'Nombre', t: 'texto', max: 80 }, { n: 'correo', e: 'Correo para entrar', t: 'correo', max: 200 }]} guardar={(v) => cambiar(persona, v, 'Datos guardados')} />
      ) : borrar ? (
        <Formulario campos={[{ n: 'correo', e: `Escriba ${persona.correo} para confirmar`, t: 'texto', max: 200 }]} inicial={{ correo: '' }} boton="Borrar para siempre" cerrar={cerrar} ocupado={accion.isPending} extra={() => <p className="nota-aviso">Se borran la cuenta y todos sus datos. No se puede deshacer.</p>} guardar={(v) => accion.mutate({ ruta: `/admin/usuarios/${persona.id}`, metodo: 'DELETE', cuerpo: v, listo: 'Cuenta borrada' }, { onSuccess: cerrar })} />
      ) : (
        <div className="cuerpo opciones">
          <button type="button" className="boton" onClick={() => setEditar(true)}>Cambiar nombre o correo</button>
          {enlace ? verEnlace
            : <button type="button" className="boton" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: `/admin/usuarios/${persona.id}/enlace` }, { onSuccess: (r) => setEnlace(enlaceDe(r.token)) })}>Enlace para cambiar la contraseña</button>}
          <button type="button" className="boton" disabled={accion.isPending} onClick={() => cambiar(persona, { rol: persona.rol === 'superadmin' ? 'usuario' : 'superadmin' }, 'Rol cambiado')}>{persona.rol === 'superadmin' ? 'Quitar superadministrador' : 'Hacer superadministrador'}</button>
          <button type="button" className="boton" disabled={accion.isPending} onClick={() => cambiar(persona, { estado: persona.estado === 'activo' ? 'bloqueado' : 'activo' }, { activo: 'Cuenta bloqueada', bloqueado: 'Cuenta desbloqueada', pendiente: 'Cuenta activada' }[persona.estado])}>{{ activo: 'Bloquear el acceso', bloqueado: 'Desbloquear', pendiente: 'Activar sin confirmar el correo' }[persona.estado]}</button>
          <button type="button" className="boton texto-peligro" onClick={() => setBorrar(true)}>Borrar la cuenta</button>
        </div>)}</Ventana>}
    </>
  );
}
