import { z } from 'zod';
import { REQUISITOS } from '../shared/clave.ts';
import { esFecha } from '../shared/fechas.ts';
import { CODIGOS } from '../shared/dinero.ts';

const TOPE = 100_000_000_000_000; // un billón de colones, en céntimos
export const texto = (max = 120) => z.string().trim().min(1, 'es obligatorio').max(max);
export const opcional = (max = 500) => z.string().trim().max(max).default('');
export const monto = z.number().int().min(0).max(TOPE);
export const montoPositivo = z.number().int().positive('debe ser mayor que cero').max(TOPE);
export const montoConSigno = z.number().int().min(-TOPE).max(TOPE).refine((n) => n !== 0, 'no puede ser cero');
export const fecha = z.string().refine(esFecha, 'no es una fecha válida');
export const mes = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'no es un mes válido');
export const dia = z.number().int().min(1).max(31);
export const dia0 = z.number().int().min(0).max(31).default(0);
export const quincena = z.union([z.literal(1), z.literal(2)]);
/** Cada cuántos meses se paga: mensual, bimestral, trimestral, semestral o anual. */
export const cadaMeses = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(6), z.literal(12)]).default(1);
export const color = z.number().int().min(0).max(7).default(0);
export const ref = z.number().int().positive().nullable().default(null);
export const si = z.boolean().transform(Number);
export const moneda = z.enum(CODIGOS).default('CRC');
/** Nombres de tarjetas y cuentas: nunca el número completo. Se admite un teléfono (8 dígitos) para SINPE. */
const NUMERO_LARGO = /(?:\d[\s.-]*){9,}/;
export const sinNumeroCompleto = (t: string): boolean => !NUMERO_LARGO.test(t);
export const MENSAJE_NUMERO = 'no debe llevar el número completo de la tarjeta o cuenta';
export const correo = z.string().trim().toLowerCase().pipe(z.email('no es un correo válido')).pipe(z.string().max(200));
/** Sin enlaces ni etiquetas: el nombre sale en correos y no debe servir para publicidad ni engaños. */
export const nombrePersona = z.string().trim().min(1, 'es obligatorio').max(80).refine((t) => !/[<>@/\\\p{Cc}]|:|www\.|\.(com|net|org|info|xyz|ru|cn|top)\b/iu.test(t), 'solo puede llevar el nombre, sin enlaces ni símbolos');
export const claveNueva = z.string().max(200).superRefine((t, c) => { const r = REQUISITOS.find((x) => !x.cumple(t)); if (r) c.addIssue({ code: 'custom', message: r.falta }); });
