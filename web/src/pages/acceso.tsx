import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { consultas, pedir } from '../api.ts';
import { Logo } from '../marco.tsx';
import type { Estado } from '../tipos.ts';
import { Formulario, type Campo, type Valores } from '../ui/base.tsx';

type Modo = 'entrar' | 'registro' | 'inicial' | 'restablecer';
const CORREO: Campo = { n: 'correo', e: 'Correo', t: 'correo', auto: 'username' };
const NUEVA: Campo = { n: 'clave', e: 'Contraseña', t: 'clave', auto: 'new-password', ayuda: 'Al menos 10 caracteres. Una frase corta funciona bien.' };
const NOMBRE: Campo = { n: 'nombre', e: 'Nombre', t: 'texto', max: 80, auto: 'name' };
const TEXTOS: Record<Modo, { titulo: string; bajada: string; boton: string; campos: Campo[] }> = {
  entrar: { titulo: 'Entrar', bajada: 'Use el correo con el que creó su cuenta.', boton: 'Entrar', campos: [CORREO, { n: 'clave', e: 'Contraseña', t: 'clave', auto: 'current-password' }] },
  registro: { titulo: 'Crear cuenta', bajada: 'El administrador revisa cada solicitud antes de dar acceso.', boton: 'Enviar solicitud', campos: [NOMBRE, CORREO, NUEVA] },
  inicial: { titulo: 'Configurar Caudal', bajada: 'Esta primera cuenta será la del superadministrador.', boton: 'Crear superadministrador', campos: [{ n: 'codigo', e: 'Código inicial', t: 'texto', ayuda: 'Aparece en la ventana donde inició el servidor.' }, NOMBRE, CORREO, NUEVA] },
  restablecer: { titulo: 'Nueva contraseña', bajada: 'El enlace sirve una sola vez.', boton: 'Guardar contraseña', campos: [{ ...NUEVA, e: 'Contraseña nueva' }] },
};

export function Acceso({ estado }: { estado: Estado }) {
  const { pathname, hash } = useLocation();
  const navegar = useNavigate();
  const secreto = hash.slice(1); // va después del #, así nunca llega a los registros del servidor
  const [modo, setModo] = useState<Modo>(estado.falta_superadmin ? 'inicial' : pathname === '/restablecer' && secreto ? 'restablecer' : 'entrar');
  const [mensaje, setMensaje] = useState('');
  const enviar = useMutation({
    mutationFn: (v: Valores) => pedir<{ mensaje?: string }>(`/acceso/${modo}`, 'POST', modo === 'restablecer' ? { ...v, token: secreto } : v),
    onSuccess: async (r) => {
      if (modo === 'registro' || modo === 'restablecer') { setMensaje(r.mensaje ?? 'Contraseña cambiada. Ya puede entrar.'); setModo('entrar'); navegar('/', { replace: true }); return; }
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
        <p>Vea cuánto le queda antes de que termine el mes.</p>
        <svg viewBox="0 0 600 200" preserveAspectRatio="none"><path className="guia" d="M0 200H600M0 130H600M0 60H600" /><path d="M0 90L40 150H120L160 128H240L280 160H300L320 40H380L420 78" /><path className="prevista" d="M420 78L480 92H540L570 24L600 38" /></svg>
      </section>
      <section className="acceso-forma">
        <div>
          <h1>{t.titulo}</h1><p>{t.bajada}</p>
          {mensaje && <p className="nota-ok" role="status">{mensaje}</p>}
          {enviar.error && <p className="nota-error" role="alert">{enviar.error.message}</p>}
          <Formulario key={modo} campos={t.campos} inicial={{ codigo: secreto, nombre: '', correo: '', clave: '' }} boton={t.boton} ocupado={enviar.isPending}
            guardar={(v) => { setMensaje(''); enviar.mutate(Object.fromEntries(t.campos.map((c) => [c.n, v[c.n]]))); }} />
          {modo === 'entrar' && estado.registro === 'aprobacion' && <p className="cambio">¿No tiene cuenta? <button type="button" className="enlace" onClick={() => { enviar.reset(); setModo('registro'); }}>Crear una</button></p>}
          {modo === 'registro' && <p className="cambio">¿Ya tiene cuenta? <button type="button" className="enlace" onClick={() => { enviar.reset(); setModo('entrar'); }}>Entrar</button></p>}
        </div>
      </section>
    </main>
  );
}
