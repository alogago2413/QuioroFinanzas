import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { consultas, pedir } from '../api.ts';
import { Logo } from '../marco.tsx';
import type { Estado } from '../tipos.ts';
import { Formulario, type Campo, type Valores } from '../ui/base.tsx';
import { MOTIVO } from '../ui/inactividad.tsx';

type Modo = 'entrar' | 'registro' | 'inicial' | 'restablecer' | 'olvido' | 'confirmar';
const CORREO: Campo = { n: 'correo', e: 'Correo', t: 'correo', auto: 'username' };
const NUEVA: Campo = { n: 'clave', e: 'Contraseña', t: 'clave', auto: 'new-password' };
export const CONFIRMAR: Campo = { n: 'confirmar', e: 'Confirmar contraseña', t: 'clave', auto: 'new-password', igualA: 'clave' };
const NOMBRE: Campo = { n: 'nombre', e: 'Nombre', t: 'texto', max: 80, auto: 'name' };
const TEXTOS: Record<Modo, { titulo: string; bajada: string; boton: string; campos: Campo[] }> = {
  entrar: { titulo: 'Entrar', bajada: 'Use el correo con el que creó su cuenta.', boton: 'Entrar', campos: [CORREO, { n: 'clave', e: 'Contraseña', t: 'clave', auto: 'current-password' }] },
  registro: { titulo: 'Crear cuenta', bajada: 'Le enviaremos un correo para confirmar que es suyo. Al confirmarlo ya puede entrar. Por seguridad, de cada ingreso se guarda la fecha, la IP, el lugar aproximado y el equipo.', boton: 'Crear cuenta', campos: [NOMBRE, CORREO, NUEVA, CONFIRMAR] },
  inicial: { titulo: 'Configurar Quioro', bajada: 'Esta primera cuenta será la del superadministrador.', boton: 'Crear superadministrador', campos: [{ n: 'codigo', e: 'Código inicial', t: 'texto', ayuda: 'Aparece en la ventana donde inició el servidor.' }, NOMBRE, CORREO, NUEVA, CONFIRMAR] },
  restablecer: { titulo: 'Nueva contraseña', bajada: 'El enlace sirve una sola vez.', boton: 'Guardar contraseña', campos: [{ ...NUEVA, e: 'Contraseña nueva' }, CONFIRMAR] },
  olvido: { titulo: '¿Olvidó su contraseña?', bajada: 'Escriba el correo de su cuenta y le enviaremos un enlace para poner una nueva.', boton: 'Enviar enlace', campos: [CORREO] },
  confirmar: { titulo: 'Confirme su correo', bajada: 'Escriba la contraseña que registró para terminar.', boton: 'Confirmar', campos: [{ n: 'clave', e: 'Contraseña', t: 'clave', auto: 'current-password' }] },
};

export function Acceso({ estado }: { estado: Estado }) {
  const { pathname, hash } = useLocation();
  const navegar = useNavigate();
  const secreto = hash.slice(1); // va después del #, así nunca llega a los registros del servidor
  const [modo, setModo] = useState<Modo>(estado.falta_superadmin ? 'inicial' : pathname === '/restablecer' && secreto ? 'restablecer' : pathname === '/confirmar' && secreto ? 'confirmar' : 'entrar');
  const [sitio, setSitio] = useState(''); // trampa para programas: las personas no ven este campo
  const [mensaje, setMensaje] = useState(() => (sessionStorage.getItem(MOTIVO) ? 'La sesión se cerró porque pasó un rato sin usarse. Entre de nuevo para continuar.' : ''));
  useEffect(() => sessionStorage.removeItem(MOTIVO), []);
  const enviar = useMutation({
    mutationFn: (v: Valores) => pedir<{ mensaje?: string; entro?: boolean }>(`/acceso/${modo}`, 'POST', modo === 'restablecer' || modo === 'confirmar' ? { ...v, token: secreto } : modo === 'registro' || modo === 'olvido' ? { ...v, sitio } : v),
    onSuccess: async (r) => {
      if (modo !== 'entrar' && modo !== 'inicial' && !r.entro) { setMensaje(r.mensaje ?? 'Contraseña cambiada. Ya puede entrar.'); setModo('entrar'); navegar('/', { replace: true }); return; }
      navegar('/', { replace: true });
      consultas.clear();
      await consultas.invalidateQueries();
      window.location.reload();
    },
  });
  const t = TEXTOS[modo];
  return (
    <main className="acceso">
      <section className="acceso-arte" aria-hidden>
        <Logo />
        <p>Sus finanzas claras, en un solo lugar.</p>
        <svg viewBox="0 0 600 200" preserveAspectRatio="none"><path className="guia" d="M0 200H600M0 130H600M0 60H600" /><path d="M0 90L40 150H120L160 128H240L280 160H300L320 40H380L420 78" /><path className="prevista" d="M420 78L480 92H540L570 24L600 38" /></svg>
      </section>
      <section className="acceso-forma">
        <div>
          <h1>{t.titulo}</h1><p>{t.bajada}</p>
          {mensaje && <p className="nota-ok" role="status">{mensaje}</p>}
          {enviar.error && <p className="nota-error" role="alert">{enviar.error.message}</p>}
          {estado.usuario && mensaje ? <a className="boton primario" href="/">Continuar</a> : <>
          {(modo === 'registro' || modo === 'olvido') && <div className="trampa" aria-hidden><label>No llene este campo<input tabIndex={-1} autoComplete="off" value={sitio} onChange={(e) => setSitio(e.target.value)} /></label></div>}
          <Formulario key={modo} campos={t.campos} inicial={{ codigo: secreto, nombre: '', correo: '', clave: '', confirmar: '' }} boton={t.boton} ocupado={enviar.isPending}
            guardar={(v) => { setMensaje(''); enviar.mutate(Object.fromEntries(t.campos.map((c) => [c.n, v[c.n]]))); }} />
          {modo === 'entrar' && estado.olvido && <p className="cambio"><button type="button" className="enlace" onClick={() => { enviar.reset(); setMensaje(''); setModo('olvido'); }}>¿Olvidó su contraseña?</button></p>}
          {modo === 'entrar' && estado.registro === 'abierto' && <p className="cambio">¿No tiene cuenta? <button type="button" className="enlace" onClick={() => { enviar.reset(); setModo('registro'); }}>Crear una</button></p>}
          {(modo === 'registro' || modo === 'olvido') && <p className="cambio">{modo === 'registro' ? '¿Ya tiene cuenta?' : '¿Ya la recordó?'} <button type="button" className="enlace" onClick={() => { enviar.reset(); setModo('entrar'); }}>Entrar</button></p>}
          </>}
        </div>
      </section>
    </main>
  );
}
