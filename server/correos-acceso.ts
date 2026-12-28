import { config } from './config.ts';
import { enviarCorreo, escapar, plantilla, type Correo } from './correo.ts';
import { db } from './db.ts';
import { limitar } from './seguridad.ts';

/** La dirección sale de la configuración y nunca del encabezado Host, que lo puede inventar quien hace la solicitud. */
const BASE = config.urlPublica || `http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.puerto}`;
const NO_FUE = 'Si usted no lo pidió, no haga nada: sin su contraseña no se crea ni se cambia nada.';

/** Estos correos van a direcciones sin comprobar: nunca llevan texto escrito por quien llenó el formulario. */
function armar(para: string, asunto: string, parrafos: string[], boton: { texto: string; ruta: string }, pie: string): Correo {
  const url = `${BASE}${boton.ruta}`;
  const html = plantilla(`${parrafos.map((p) => `<p style="margin:0 0 14px">${escapar(p)}</p>`).join('')}<p style="margin:20px 0"><a href="${escapar(url)}" style="display:inline-block;background:#0b7a75;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:8px">${escapar(boton.texto)}</a></p><p style="margin:0 0 14px;color:#51666a;font-size:13px">Si el botón no abre, copie esta dirección en su navegador:<br>${escapar(url)}</p><p style="margin:0;color:#51666a;font-size:13px">${escapar(pie)}</p>`);
  return { para, asunto, texto: [...parrafos, `${boton.texto}: ${url}`, pie].join('\n\n'), html };
}
export const correoConfirmar = (para: string, token: string) => armar(para, 'Confirme su correo en Caudal', ['Recibimos una solicitud para usar este correo en Caudal.', 'Abra el enlace y escriba la contraseña de la cuenta. Sirve una sola vez y vence en 24 horas.'], { texto: 'Confirmar mi correo', ruta: `/confirmar#${token}` }, NO_FUE);
export const correoYaExiste = (para: string) => armar(para, 'Ya tiene una cuenta en Caudal', ['Alguien intentó registrar este correo, pero ya tiene una cuenta.', 'Si fue usted, entre con su contraseña. Si no la recuerda, use «¿Olvidó su contraseña?».'], { texto: 'Entrar a Caudal', ruta: '/' }, NO_FUE);
export const correoOlvido = (para: string, token: string) => armar(para, 'Cambie su contraseña de Caudal', ['Recibimos una solicitud para poner una contraseña nueva en su cuenta.', 'El enlace sirve una sola vez y vence en 1 hora.'], { texto: 'Poner una contraseña nueva', ruta: `/restablecer#${token}` }, 'Si usted no lo pidió, no haga nada: su contraseña sigue igual. No comparta este enlace con nadie.');
const cuando = () => new Date().toLocaleString('es-CR', { timeZone: 'America/Costa_Rica', dateStyle: 'long', timeStyle: 'short' });
export const correoClaveCambiada = (para: string) => armar(para, 'Se cambió la contraseña de su cuenta', [`La contraseña de su cuenta de Caudal se cambió el ${cuando()}.`, 'Si fue usted, no tiene que hacer nada. Si no fue usted, ponga una nueva de inmediato con «¿Olvidó su contraseña?» y avise a quien administra el sistema.'], { texto: 'Ir a Caudal', ruta: '/' }, 'Caudal nunca le pide su contraseña por correo.');
export const correoCambioDireccion = (para: string) => armar(para, 'Se cambió el correo de su cuenta', [`El correo para entrar a su cuenta de Caudal se cambió el ${cuando()}. Esta dirección ya no sirve para entrar.`, 'Si no fue usted, avise de inmediato a quien administra el sistema.'], { texto: 'Ir a Caudal', ruta: '/' }, 'Caudal nunca le pide su contraseña por correo.');
export const correoAprobada = (para: string) => armar(para, 'Su cuenta de Caudal está lista', ['El administrador aprobó su cuenta. Ya puede entrar con el correo y la contraseña que registró.'], { texto: 'Entrar a Caudal', ruta: '/' }, 'Caudal nunca le pide su contraseña por correo.');
const correoPorAprobar = (para: string, nueva: string) => armar(para, 'Hay una cuenta por aprobar en Caudal', [`${nueva} confirmó su correo y espera su aprobación.`], { texto: 'Revisar la solicitud', ruta: '/admin' }, 'Apruebe solo a personas que conoce.');

/** Tope diario de correos hacia direcciones que cualquiera puede escribir: protege la reputación y el cupo de la cuenta que envía. */
export const limitarCorreosAcceso = () => limitar('correos-acceso', 60, 86_400);

const registrarFallo = (tarea: string, e: unknown) => console.error(JSON.stringify({ nivel: 'error', tarea, error: (e as { code?: string }).code ?? (e as Error).name }));
/** Avisos que no deben impedir lo que ya se hizo. */
export async function avisar(correo: Correo): Promise<void> {
  try { await enviarCorreo(correo); } catch (e) { registrarFallo('aviso de acceso', e); }
}
export async function avisarAdministracion(nueva: string): Promise<void> {
  const jefes = await db.todos<{ correo: string }>("SELECT correo FROM usuarios WHERE rol = 'superadmin' AND estado = 'activo'");
  await Promise.all(jefes.map((j) => avisar(correoPorAprobar(j.correo, nueva))));
}
