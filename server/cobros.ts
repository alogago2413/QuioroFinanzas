// Correos a quien debe: recordatorios según la forma de pago de cada préstamo, comprobantes y estados de cuenta.
import { formatoDinero } from '../shared/dinero.ts';
import { fechaLarga, horaLocal, hoy, sumarDias } from '../shared/fechas.ts';
import { describirAbono, describirForma, diasEntre } from '../shared/prestamos.ts';
import { enviarCorreo, escapar, plantilla, type Correo, type Enviar } from './correo.ts';
import { insertar } from './crud.ts';
import { db } from './db.ts';
import { leerPrestamista, prestamosDe, type Abono, type Deudor, type PrestamoConEstado } from './prestamos.ts';
import { cuando, HORA } from './recordatorios.ts';

export type TipoCorreo = 'recordatorio' | 'estado' | 'comprobante';
interface Quien { id: number; nombre: string; correo: string }
interface Renglon { titulo: string; detalle: string[]; aviso?: string; monto: string; bajoMonto?: string }

/** Lo que se le debe pedir hoy de un préstamo, o null si nada se le puede cobrar todavía. */
function porCobrar(p: PrestamoConEstado, hoyIso: string, dias: number): Renglon | null {
  const { estado: e } = p;
  const m = (v: number) => formatoDinero(v, p.moneda);
  const cerca = e.proxima && diasEntre(hoyIso, e.proxima.fecha) <= dias ? e.proxima : null;
  if (!cerca && !e.vencido) return null;
  const atraso = e.vencido ? `Tiene ${e.cuotas_vencidas === 1 ? 'un pago atrasado' : `${e.cuotas_vencidas} pagos atrasados`} desde el ${fechaLarga(e.atrasado_desde)}${cerca ? `, por ${m(e.al_dia)}` : ''}.` : '';
  return {
    titulo: p.concepto, monto: m(cerca ? cerca.monto : e.al_dia), aviso: cerca ? `${cuando(cerca.fecha, hoyIso)}.` : atraso,
    detalle: [...(cerca && atraso ? [`${atraso} El monto ya incluye lo atrasado.`] : []), ...(e.mora ? [`Incluye ${m(e.mora)} de interés por atraso.`] : []), `Saldo total: ${m(e.total)}.`],
  };
}
function resumen(p: PrestamoConEstado): Renglon {
  const { estado: e } = p;
  const m = (v: number) => formatoDinero(v, p.moneda);
  return {
    titulo: p.concepto, monto: m(e.total), bajoMonto: 'por pagar', ...(e.vencido ? { aviso: `Atrasado: ${m(e.al_dia)} desde el ${fechaLarga(e.atrasado_desde)}.` } : {}),
    detalle: [`Prestado el ${fechaLarga(p.inicio)}: ${m(p.monto)}. Ha abonado ${m(e.abonado)}.`, ...(p.tasa ? [`Interés del ${p.tasa.toLocaleString('es-CR')} % anual${e.interes || e.mora ? `. Hoy debe ${m(e.interes + e.mora)} de intereses` : ''}.`] : []),
      ...(e.total && p.forma !== 'libre' ? [`${describirForma(p)}.${e.proxima ? ` Próximo pago: ${m(e.proxima.monto)}, el ${fechaLarga(e.proxima.fecha)}.` : ''}`] : [])],
  };
}

async function armar(u: Quien, d: Deudor, asunto: string, intro: string, renglones: Renglon[], mensaje = ''): Promise<Correo & { mensaje: string }> {
  const comoPagar = (await leerPrestamista(u.id)).como_pagar;
  const pie = `Este correo se lo envía ${u.nombre} desde Caudal. Si tiene una consulta, respóndalo y le llega directamente. Si ya hizo el pago, avísele por este medio.`;
  const saludo = `Hola, ${d.nombre.split(/\s+/)[0]}.`;
  const cuerpo = [saludo, ...(mensaje ? ['', mensaje] : []), '', intro, '', ...renglones.map((r) => `- ${r.titulo}: ${r.monto}${r.bajoMonto ? ` ${r.bajoMonto}` : ''}. ${[r.aviso, ...r.detalle].filter(Boolean).join(' ')}`), ...(comoPagar ? ['', `Cómo pagar: ${comoPagar}`] : [])].join('\n');
  const texto = `${cuerpo}\n\n${pie}`;
  const parrafos = (t: string) => escapar(t).replace(/\r?\n/g, '<br>');
  const filas = renglones.map((r) => `<tr><td style="padding:14px 0;border-top:1px solid #dfe7e6"><b style="font-size:16px">${escapar(r.titulo)}</b>${r.aviso ? `<br><span style="color:#b3361a;font-weight:600">${escapar(r.aviso)}</span>` : ''}${r.detalle.map((x) => `<br><span style="color:#51666a">${escapar(x)}</span>`).join('')}</td><td align="right" valign="top" style="padding:14px 0 14px 12px;border-top:1px solid #dfe7e6;font-weight:700;font-size:17px;white-space:nowrap">${escapar(r.monto)}${r.bajoMonto ? `<br><span style="font-size:12px;font-weight:400;color:#51666a">${escapar(r.bajoMonto)}</span>` : ''}</td></tr>`).join('');
  const html = plantilla(`<p style="margin:0 0 14px">${escapar(saludo)}</p>${mensaje ? `<p style="margin:0 0 14px">${parrafos(mensaje)}</p>` : ''}<p style="margin:0 0 14px">${escapar(intro)}</p><table role="presentation" width="100%" style="border-collapse:collapse">${filas}</table>${comoPagar ? `<p style="margin:16px 0 0;padding:12px 14px;background:#e8f3f1;border-radius:8px"><b>Cómo pagar</b><br>${parrafos(comoPagar)}</p>` : ''}<p style="margin:16px 0 0;color:#51666a;font-size:13px">${escapar(pie)}</p>`);
  return { para: d.correo, asunto: asunto.replace(/[\r\n]+/g, ' '), texto, html, de: `${u.nombre} (Caudal)`, responder: u.correo, mensaje: cuerpo };
}

/** Recordatorio o estado de cuenta de los préstamos indicados. Si no hay nada por cobrar pronto, el recordatorio dice cómo está cada uno. */
export function correoDeudor(u: Quien, d: Deudor, prestamos: PrestamoConEstado[], tipo: TipoCorreo, mensaje = '', hoyIso = hoy()): Promise<Correo & { mensaje: string }> {
  const cobros = tipo === 'recordatorio' ? prestamos.map((p) => porCobrar(p, hoyIso, 31) ?? resumen(p)) : prestamos.map(resumen);
  return tipo === 'recordatorio'
    ? armar(u, d, `Recordatorio de pago de ${u.nombre}`, 'Le recordamos lo que tiene pendiente:', cobros, mensaje)
    : armar(u, d, `Estado de cuenta con ${u.nombre}`, `Así está su cuenta al ${fechaLarga(hoyIso)}:`, cobros, mensaje);
}
export function correoComprobante(u: Quien, d: Deudor, p: PrestamoConEstado, a: Abono): Promise<Correo> {
  const m = (v: number) => formatoDinero(v, p.moneda);
  const r = p.estado.reparto[a.id]!;
  const intereses = r.interes + r.mora;
  return armar(u, d, `Recibimos su abono de ${m(a.monto)}`, 'Gracias. Este es el comprobante de su abono:', [{
    titulo: p.concepto, monto: m(a.monto), detalle: [`Recibido el ${fechaLarga(a.fecha)}. Comprobante n.º ${a.id}.`, ...(r.destino === 'libre' ? [] : [`Corresponde a: ${describirAbono(p.estado, a.id)}.`]), ...(a.medio ? [`Forma de pago: ${a.medio}.`] : []), ...(intereses ? [`A intereses: ${m(intereses)}. A la deuda: ${m(r.capital)}.`] : []), r.saldo ? `Le queda por pagar: ${m(r.saldo)}.` : 'Con este abono terminó de pagar.'],
  }]);
}

export async function enviarADeudor(u: Quien, d: Deudor, tipo: TipoCorreo, c: Correo, enviar: Enviar = enviarCorreo): Promise<void> {
  await enviar(c);
  await insertar(db, 'deudor_correos', u.id, { deudor_id: d.id, creado: new Date().toISOString(), tipo, asunto: c.asunto, para: c.para });
}

/** Avisos que tocan hoy para un préstamo: antes del pago, el día que vence y mientras siga atrasado. */
function etapas(p: PrestamoConEstado, hoyIso: string): string[] {
  const { proxima, vencido, atrasado_desde, dias_atraso } = p.estado;
  const lista: string[] = [];
  const faltan = proxima ? diasEntre(hoyIso, proxima.fecha) : Infinity;
  if (proxima && faltan <= p.dias_aviso) lista.push(`prestamo:${p.id}:${proxima.fecha}:${faltan <= 0 ? 'vence' : 'antes'}`);
  if (vencido) {
    const vuelta = p.insistir ? Math.floor(dias_atraso / p.insistir) : 0;
    if (vuelta) lista.push(`prestamo:${p.id}:${atrasado_desde}:atraso${vuelta}`);
    else if (dias_atraso <= 7) lista.push(`prestamo:${p.id}:${atrasado_desde}:vence`);
  }
  return lista;
}

/** Revisa los préstamos con recordatorio y manda a cada quien un solo correo con lo suyo. */
export async function revisarCobros(enviar: Enviar = enviarCorreo, ahora = new Date()): Promise<number> {
  if (horaLocal(ahora) < HORA) return 0;
  const hoyIso = hoy(ahora);
  let enviados = 0;
  const usuarios = await db.todos<Quien>("SELECT id, correo, nombre FROM usuarios u WHERE estado = 'activo' AND EXISTS (SELECT 1 FROM prestamos p WHERE p.user_id = u.id AND p.recordar = 1 AND p.activo = 1)");
  for (const u of usuarios) {
    const deudores = await db.todos<Deudor>("SELECT * FROM deudores WHERE user_id = ? AND activo = 1 AND correo <> ''", [u.id]);
    const prestamos = (await prestamosDe(u.id, hoyIso)).filter((p) => p.recordar && p.activo && p.estado.total > 0);
    const ya = new Set((await db.todos<{ clave: string }>("SELECT clave FROM recordatorios WHERE user_id = ? AND clave LIKE 'prestamo:%'", [u.id])).map((x) => x.clave));
    for (const d of deudores) {
      const toca = prestamos.filter((p) => p.deudor_id === d.id).map((p) => ({ p, claves: etapas(p, hoyIso) })).filter((x) => x.claves.some((k) => !ya.has(k)));
      if (!toca.length) continue;
      try {
        const renglones = toca.map(({ p }) => porCobrar(p, hoyIso, p.dias_aviso)!);
        const uno = toca.length === 1 && !toca[0]!.p.estado.vencido ? `: ${renglones[0]!.aviso!.replace(/\.$/, '').toLowerCase()}` : '';
        await enviarADeudor(u, d, 'recordatorio', await armar(u, d, `Recordatorio de pago de ${u.nombre}${uno}`, 'Le recordamos lo que tiene pendiente:', renglones), enviar);
        enviados += 1;
        for (const k of toca.flatMap((x) => x.claves)) await db.correr('INSERT INTO recordatorios (user_id, clave, enviado) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [u.id, k, hoyIso]);
      } catch (e) {
        // Sin correo, nombre ni montos en el registro. Se vuelve a intentar en la próxima revisión.
        console.error(JSON.stringify({ nivel: 'error', tarea: 'cobros', usuario: u.id, error: (e as { code?: string }).code ?? (e as Error).name }));
      }
    }
    await db.correr("DELETE FROM recordatorios WHERE user_id = ? AND clave LIKE 'prestamo:%' AND enviado < ?", [u.id, sumarDias(hoyIso, -120)]);
  }
  return enviados;
}
