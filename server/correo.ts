import { createTransport, type Transporter } from 'nodemailer';
import { config } from './config.ts';

export interface Correo { para: string; asunto: string; texto: string; html: string }
export type Enviar = (c: Correo) => Promise<void>;

export const correoListo = (): boolean => Boolean(config.correo.servidor && config.correo.remitente && (!config.correo.usuario || config.correo.clave));

let transporte: Transporter | undefined;
/** Envía por el servidor SMTP de las variables de entorno. Siempre con conexión cifrada, salvo un servidor en este mismo equipo. */
export const enviarCorreo: Enviar = async ({ para, asunto, texto, html }) => {
  if (!correoListo()) throw new Error('Falta configurar el correo (variables SMTP_*).');
  const { servidor, puerto, usuario, clave, remitente } = config.correo;
  const local = servidor === 'localhost' || servidor === '127.0.0.1';
  transporte ??= createTransport({
    host: servidor, port: puerto, secure: puerto === 465, requireTLS: puerto !== 465 && !local,
    auth: usuario ? { user: usuario, pass: clave } : undefined,
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
  });
  await transporte.sendMail({ from: { name: 'Caudal', address: remitente }, to: para, subject: asunto, text: texto, html });
};
