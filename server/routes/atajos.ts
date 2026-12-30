import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { CODIGOS, formatoDinero, leerMonto, type Moneda } from '../../shared/dinero.ts';
import { esFecha, hoy, horaLocal } from '../../shared/fechas.ts';
import { texto } from '../campos.ts';
import { categoriaAprendida } from '../comercios.ts';
import { monedaPrincipal, reconocerTarjeta } from '../cuentas.ts';
import { insertar } from '../crud.ts';
import { db, transaccion } from '../db.ts';
import { ErrorApi, idDe, leerCuerpo } from '../errores.ts';
import { huella, ipDe, limitar, nuevoToken, type Entorno } from '../seguridad.ts';

/** Gestión de llaves desde la aplicación (con sesión). */
export const tokens = new Hono<Entorno>();
tokens.get('/', async (c) => c.json(await db.todos('SELECT id, nombre, pista, creado, ultimo_uso, usos FROM tokens_api WHERE user_id = ? ORDER BY id DESC', [c.get('usuario').id])));
tokens.post('/', async (c) => {
  const uid = c.get('usuario').id;
  const { nombre } = await leerCuerpo(c, z.object({ nombre: texto(60) }));
  const cantidad = await db.uno<{ n: number }>('SELECT COUNT(*) n FROM tokens_api WHERE user_id = ?', [uid]);
  if ((cantidad?.n ?? 0) >= 10) throw new ErrorApi(409, 'Tiene 10 llaves. Borre alguna que ya no use.');
  const token = `cau_${nuevoToken(24)}`;
  await insertar(db, 'tokens_api', uid, { nombre, token_hash: huella(token), pista: token.slice(-4), creado: new Date().toISOString() });
  return c.json({ token }, 201); // solo se muestra esta vez; se guarda su huella
});
/** Enlace para agregar el atajo ya armado. Lo comparte quien administra. */
export const ENLACE_ATAJO = /^https:\/\/www\.icloud\.com\/shortcuts\/[0-9a-f]{32}\/?$/i;
export const enlaceAtajo = async (): Promise<string> => (await db.uno<{ valor: string }>("SELECT valor FROM ajustes_sistema WHERE clave = 'atajo_iphone'"))?.valor ?? '';
tokens.get('/atajo', async (c) => c.json({ enlace: await enlaceAtajo() }));
/** Lo último que llegó desde Wallet, para saber si la conexión funciona. */
tokens.get('/recepciones', async (c) => c.json(await db.todos('SELECT id, creado, ok, detalle, comercio, tarjeta, monto FROM recepciones WHERE user_id = ? ORDER BY id DESC LIMIT 20', [c.get('usuario').id])));
tokens.delete('/:id', async (c) => {
  await db.correr('DELETE FROM tokens_api WHERE id = ? AND user_id = ?', [idDe(c), c.get('usuario').id]);
  return c.json({ ok: true });
});

/** API pública v1 para Atajos de iPhone. Se autentica con "Authorization: Bearer <llave>", sin cookies. */
type EntornoV1 = { Variables: { uid: number; nombre: string; tokenId: number } };
export const v1 = new Hono<EntornoV1>();

v1.use('*', async (c, next) => {
  const llave = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1];
  const fila = llave ? await db.uno<{ id: number; user_id: number; nombre: string }>(
    "SELECT t.id, t.user_id, u.nombre FROM tokens_api t JOIN usuarios u ON u.id = t.user_id WHERE t.token_hash = ? AND u.estado = 'activo'", [huella(llave)]) : null;
  if (!fila) {
    await limitar(`v1-mal:${ipDe(c)}`, 30, 900);
    throw new ErrorApi(401, 'La llave no es válida. Cree una nueva en Caudal, en Apple Wallet.');
  }
  await limitar(`v1:${fila.id}`, 120, 60);
  c.set('uid', fila.user_id);
  c.set('nombre', fila.nombre);
  c.set('tokenId', fila.id);
  await next();
});

const sinNumero = (t: string) => t.replace(/(?:\d[\s-]*){9,}/g, (n) => n.replace(/\D/g, '').slice(-4));
async function anotarRecepcion(uid: number, ok: boolean, detalle: string, d: { comercio?: unknown; tarjeta?: unknown; monto?: unknown } = {}): Promise<void> {
  const corto = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 120) : '');
  await insertar(db, 'recepciones', uid, { creado: new Date().toISOString(), ok: ok ? 1 : 0, detalle: detalle.slice(0, 200), comercio: corto(d.comercio), tarjeta: sinNumero(corto(d.tarjeta)), monto: corto(d.monto) });
  await db.correr('DELETE FROM recepciones WHERE user_id = ? AND id NOT IN (SELECT id FROM recepciones WHERE user_id = ? ORDER BY id DESC LIMIT 50)', [uid, uid]);
}

v1.get('/prueba', async (c) => {
  await anotarRecepcion(c.get('uid'), true, 'Prueba de conexión');
  return c.json({ ok: true, mensaje: `Conectado con la cuenta de ${c.get('nombre')}.` });
});

const suelto = z.union([z.string(), z.number()]).nullish().transform((v) => (v == null ? '' : String(v).trim().slice(0, 200)));
/** Acepta los nombres de campo en español o como los llama Apple en inglés, con o sin mayúsculas. */
const NOMBRES: Record<string, string> = { amount: 'monto', importe: 'monto', cantidad: 'monto', merchant: 'comercio', comerciante: 'comercio', 'tarjeta o pase': 'tarjeta', card: 'tarjeta', pass: 'tarjeta', 'card or pass': 'tarjeta', name: 'nombre', currency: 'moneda', date: 'fecha', status: 'estado' };
const traducir = (v: unknown): unknown => (v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.entries(v).map(([k, x]) => { const n = k.trim().toLowerCase(); return [Object.hasOwn(NOMBRES, n) ? NOMBRES[n]! : n, x]; })) : v);
const entrada = z.preprocess(traducir, z.object({
  monto: z.union([z.string().max(60), z.number()]).nullish().transform((v) => v ?? ''), comercio: suelto, tarjeta: suelto, nombre: suelto, moneda: suelto, fecha: suelto, id: suelto, estado: suelto,
}));
/** Apple no documenta un dato de "pago rechazado": se reconoce por el texto, venga en el campo que venga. */
const RECHAZADO = /\b(rechazad[oa]|declinad[oa]|denegad[oa]|declined|rejected|no aprobad[oa]|not approved)\b/i;

v1.post('/transacciones', async (c) => {
  try { return await registrarCompra(c); } catch (e) {
    // La compra no se pierde de vista: queda anotada con el motivo para registrarla a mano.
    const crudo = traducir(await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    await anotarRecepcion(c.get('uid'), false, e instanceof ErrorApi ? e.message : 'No se pudo guardar. Anótela a mano.', crudo ?? {});
    throw e;
  }
});

async function registrarCompra(c: Context<EntornoV1>) {
  const uid = c.get('uid');
  const d = await leerCuerpo(c, entrada);
  // Al ejecutar el atajo a mano, el iPhone no manda datos de ningún pago: sirve para comprobar la conexión.
  if (String(d.monto).trim() === '' && !d.comercio && !d.tarjeta && !d.nombre) {
    await anotarRecepcion(uid, true, 'Prueba del atajo, sin ninguna compra');
    return c.json({ ok: true, mensaje: 'El atajo está conectado. Falta probarlo con un pago.' });
  }
  // El banco no lo cobró: queda anotado como recibido, pero no es una compra.
  if ([d.estado, d.nombre, d.comercio, String(d.monto)].some((t) => RECHAZADO.test(t))) {
    const mensaje = `Pago rechazado, no se registró${d.comercio ? `: ${d.comercio.slice(0, 80)}` : ''}`;
    await anotarRecepcion(uid, true, mensaje, d);
    return c.json({ ok: true, rechazado: true, mensaje });
  }
  const leido = leerMonto(d.monto);
  if (!leido || leido.centimos === 0) throw new ErrorApi(422, `No se pudo leer el monto "${String(d.monto)}".`);
  const pedida = d.moneda ? leerMonto(`1 ${d.moneda}`)?.moneda : null;
  if (d.moneda && !pedida) throw new ErrorApi(422, `La moneda debe ser un código como ${CODIGOS.slice(0, 5).join(', ')}.`);
  const indicada = pedida ?? leido.moneda;
  const moneda: Moneda = indicada ?? await monedaPrincipal(uid);
  // Por si alguna vez llega un número completo: solo se guardan los últimos 4 dígitos.
  const tarjeta = sinNumero(d.tarjeta).slice(0, 80);
  const monto = Math.abs(leido.centimos);
  const tipo = leido.centimos < 0 ? 'ingreso' : 'gasto'; // un monto negativo es una devolución
  const comercio = (d.comercio || d.nombre || 'Compra con tarjeta').slice(0, 120);

  let fecha = hoy();
  let hora = horaLocal();
  if (d.fecha) {
    if (esFecha(d.fecha)) { fecha = d.fecha; hora = ''; }
    else {
      const instante = /^\d{4}-\d{2}-\d{2}T/.test(d.fecha) ? new Date(d.fecha) : null;
      if (!instante || Number.isNaN(instante.getTime())) throw new ErrorApi(422, 'La fecha debe venir en formato ISO 8601 (2026-12-24T10:30:00-06:00).');
      fecha = hoy(instante);
      hora = horaLocal(instante);
    }
  }

  const resultado = await transaccion(async (t) => {
    // Repetidos: por id si viene; si no, misma tarjeta, comercio y monto en menos de dos minutos.
    if (d.id && await t.uno('SELECT 1 x FROM compras_wallet WHERE user_id = ? AND id_externo = ?', [uid, d.id])) return { repetido: true, cuenta: '', categoria: null };
    // Si la tarjeta no está registrada, la compra igual llega: la persona dice cuál es al revisarla.
    const cuenta = await reconocerTarjeta(t, uid, tarjeta);
    if (!d.id && await t.uno(
      `SELECT 1 x FROM compras_wallet WHERE user_id = ? AND monto = ? AND moneda = ? AND tipo = ? AND comercio = ? AND tarjeta = ? AND fecha = ? AND creado > ?`,
      [uid, monto, moneda, tipo, comercio, tarjeta, fecha, new Date(Date.now() - 120_000).toISOString()])) return { repetido: true, cuenta: cuenta?.nombre ?? '', categoria: null };
    const categoriaId = await categoriaAprendida(t, uid, comercio);
    const categoria = categoriaId ? (await t.uno<{ nombre: string }>('SELECT nombre FROM categorias WHERE id = ?', [categoriaId]))?.nombre ?? null : null;
    // Queda por aprobar: no cuenta en ningún presupuesto hasta que la persona lo decida. La categoría es solo una sugerencia.
    await insertar(t, 'compras_wallet', uid, {
      tipo, fecha, hora, monto, moneda, cuenta_id: cuenta?.id ?? null, categoria_id: categoriaId, comercio, tarjeta, monto_texto: String(d.monto).trim().slice(0, 60), moneda_indicada: indicada ? 1 : 0, id_externo: d.id || null, creado: new Date().toISOString(),
    });
    await t.correr('UPDATE tokens_api SET ultimo_uso = ?, usos = usos + 1 WHERE id = ?', [new Date().toISOString(), c.get('tokenId')]);
    return { repetido: false, cuenta: cuenta?.nombre ?? '', categoria };
  });
  const detalle = `${formatoDinero(monto, moneda)} en ${comercio}`;
  const mensaje = resultado.repetido ? `Ya estaba registrado: ${detalle}` : `${detalle} · por aprobar`;
  // Lo que Wallet mande de más se deja a la vista: así se puede reconocer un pago rechazado que venga con otras palabras.
  const extra = [d.nombre !== d.comercio && d.nombre, d.estado].filter(Boolean).join(', ');
  await anotarRecepcion(uid, true, extra ? `${mensaje} · Wallet indicó: ${sinNumero(extra)}` : mensaje, d);
  return c.json({ ok: true, repetido: resultado.repetido, categoria: resultado.categoria, tarjeta: resultado.cuenta, mensaje }, resultado.repetido ? 200 : 201);
}
