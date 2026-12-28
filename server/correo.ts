import { createTransport, type Transporter } from 'nodemailer';
import { config } from './config.ts';

/** `de` es el nombre visible y `responder` a quién le llega la respuesta; la dirección que envía es siempre la del sistema. */
export interface Correo { para: string; asunto: string; texto: string; html: string; de?: string; responder?: string; adjunto?: { nombre: string; contenido: Buffer } }
export type Enviar = (c: Correo) => Promise<void>;

export const escapar = (t: string): string => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Hoja común de los correos. El contenido llega ya escapado. */
export const plantilla = (contenido: string): string => `<!doctype html><html lang="es"><body style="margin:0;padding:24px 12px;background:#eef3f3;font-family:Segoe UI,Arial,sans-serif;color:#0c3440;font-size:15px;line-height:1.5"><table role="presentation" align="center" width="100%" style="max-width:560px;background:#fff;border-radius:12px;border-collapse:separate"><tr><td style="background:#0c3440;color:#fff;padding:18px 24px;border-radius:12px 12px 0 0;font-size:18px;font-weight:700">Caudal</td></tr><tr><td style="padding:22px 24px">${contenido}</td></tr></table></body></html>`;

let sustituto: Enviar | undefined;
/** Solo para las pruebas: recibe los correos en vez de enviarlos. */
export const sustituirEnvio = (e?: Enviar): void => { sustituto = e; };
export const correoListo = (): boolean => Boolean(sustituto) || Boolean(config.correo.servidor && config.correo.remitente && (!config.correo.usuario || config.correo.clave));

let transporte: Transporter | undefined;
/** Envía por el servidor SMTP de las variables de entorno. Siempre con conexión cifrada, salvo un servidor en este mismo equipo. */
export const enviarCorreo: Enviar = async (correo) => {
  if (sustituto) return sustituto(correo);
  const { para, asunto, texto, html, de = 'Caudal', responder, adjunto } = correo;
  if (!correoListo()) throw new Error('Falta configurar el correo (variables SMTP_*).');
  const { servidor, puerto, usuario, clave, remitente } = config.correo;
  const local = servidor === 'localhost' || servidor === '127.0.0.1';
  transporte ??= createTransport({
    host: servidor, port: puerto, secure: puerto === 465, requireTLS: puerto !== 465 && !local,
    auth: usuario ? { user: usuario, pass: clave } : undefined,
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
  });
  await transporte.sendMail({ from: { name: de, address: remitente }, to: para, ...(responder ? { replyTo: responder } : {}), subject: asunto, text: texto, html, ...(adjunto ? { attachments: [{ filename: adjunto.nombre, content: adjunto.contenido, contentType: 'application/pdf' }] } : {}) });
};
