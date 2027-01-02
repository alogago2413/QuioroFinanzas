import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hoy, sumarDias, sumarMeses } from '../shared/fechas.ts';

process.env.DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), 'quioro-')), 'prueba.db')}`;
const { crearApp } = await import('../server/app.ts');
const { cliente, migrar } = await import('../server/db.ts');
const { sustituirEnvio } = await import('../server/correo.ts');
const { prepararCodigoInicial } = await import('../server/routes/acceso.ts');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const mes = hoy().slice(0, 7);
let app: ReturnType<typeof crearApp>;

class Persona {
  cookie = '';
  async pedir(metodo: string, ruta: string, cuerpo?: unknown, extra: Record<string, string> = {}): Promise<{ estado: number; datos: Json; r: Response }> {
    const r = await app.request(`/api${ruta}`, {
      method: metodo, headers: { 'content-type': 'application/json', 'x-quioro': '1', cookie: this.cookie, ...extra }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    });
    const nueva = r.headers.get('set-cookie');
    if (nueva) this.cookie = nueva.split(';')[0]!;
    const texto = await r.text();
    let datos: Json = texto;
    try { datos = JSON.parse(texto); } catch { /* CSV */ }
    return { estado: r.status, datos, r };
  }
}
const jefa = new Persona();
const ana = new Persona();
/** Segunda cuenta personal, para comprobar que nadie ve lo ajeno. */
const eva2 = new Persona();
const clave = 'Una-clave-de-prueba-1';

/** Registra y confirma con el enlace que llegaría por correo. */
async function registrar(p: Persona, nombre: string, correo: string): Promise<void> {
  let enlace = '';
  sustituirEnvio(async (c) => { enlace ||= c.texto.match(/\/confirmar#(\S+)/)?.[1] ?? ''; });
  try {
    expect((await p.pedir('POST', '/acceso/registro', { nombre, correo, clave, confirmar: clave })).estado).toBe(202);
    expect((await p.pedir('POST', '/acceso/confirmar', { token: enlace, clave })).estado).toBe(201);
  } finally { sustituirEnvio(); }
}

let empresa = 0;
let empresaEva = 0;
beforeAll(async () => {
  await migrar();
  app = crearApp();
  const codigo = await prepararCodigoInicial();
  expect((await jefa.pedir('POST', '/acceso/inicial', { codigo: 'malo', nombre: 'Jefa', correo: 'jefa@prueba.test', clave, confirmar: clave })).estado).toBe(403);
  expect((await jefa.pedir('POST', '/acceso/inicial', { codigo, nombre: 'Jefa', correo: 'jefa@prueba.test', clave, confirmar: clave })).estado).toBe(201);
  const { datos } = await jefa.pedir('POST', '/admin/usuarios', { nombre: 'Otra', correo: 'otra@prueba.test' });
  expect((await new Persona().pedir('POST', '/acceso/restablecer', { token: datos.token, clave, confirmar: clave })).estado).toBe(200);
  expect((await eva2.pedir('POST', '/acceso/entrar', { correo: 'otra@prueba.test', clave })).estado).toBe(200);
});
afterAll(() => cliente.close());

describe('acceso', () => {
  it('sin sesión no hay datos', async () => {
    expect((await new Persona().pedir('GET', '/movimientos')).estado).toBe(401);
    expect((await new Persona().pedir('GET', '/admin')).estado).toBe(401);
  });
  it('registro: confirmado el correo ya puede entrar', async () => {
    await registrar(ana, 'Ana', 'Ana@Prueba.test');
    const { datos: panel } = await jefa.pedir('GET', '/admin');
    const id = panel.usuarios.find((u: Json) => u.correo === 'ana@prueba.test').id;
    const entrada = await ana.pedir('POST', '/acceso/entrar', { correo: 'ana@prueba.test', clave });
    expect(entrada.estado).toBe(200);
    expect(entrada.r.headers.get('set-cookie')).toMatch(/HttpOnly.*SameSite=Lax/i);
    expect((await ana.pedir('GET', '/admin')).estado).toBe(403);
    expect((await ana.pedir('PUT', `/admin/usuarios/${id}`, { rol: 'superadmin' })).estado).toBe(403);
  });
  it('protege contra CSRF', async () => {
    expect((await ana.pedir('POST', '/categorias', { nombre: 'X', activo: true }, { 'x-quioro': '' })).estado).toBe(403);
    expect((await ana.pedir('POST', '/categorias', { nombre: 'X', activo: true }, { origin: 'https://malo.test', host: 'localhost' })).estado).toBe(403);
  });
  it('limita los intentos de entrada', async () => {
    const x = new Persona();
    const estados = [];
    for (let i = 0; i < 11; i += 1) estados.push((await x.pedir('POST', '/acceso/entrar', { correo: 'nadie@prueba.test', clave: 'mala' })).estado);
    expect(estados.slice(0, 10).every((e) => e === 401)).toBe(true);
    expect(estados[10]).toBe(429);
  });
});

describe('plan del mes', () => {
  let categoria: number;
  let datos: Json;
  const partida = (nombre: string) => datos.partidas.find((p: Json) => p.nombre === nombre);
  const recargar = async () => { datos = (await ana.pedir('GET', `/meses/${mes}`)).datos; };

  it('se arma desde los catálogos', async () => {
    expect((await ana.pedir('GET', '/categorias')).datos).toEqual([]); // empieza en blanco
    expect((await ana.pedir('GET', '/tasas')).datos).toEqual([]);
    expect((await ana.pedir('POST', '/categorias/sugeridas')).datos.cantidad).toBe(11);
    expect((await ana.pedir('POST', '/categorias/sugeridas')).datos.cantidad).toBe(0);
    empresa = (await ana.pedir('POST', '/empresas', { nombre: 'Oficina', sector: 'privada', pension: 'jupema', puesto: '' })).datos.id;
    empresaEva = (await eva2.pedir('POST', '/empresas', { nombre: 'Oficina', sector: 'privada', pension: 'ccss', puesto: '' })).datos.id;
    categoria = (await ana.pedir('GET', '/categorias')).datos.find((c: Json) => c.nombre === 'Supermercado').id;
    const crear = async (ruta: string, d: unknown) => { const r = await ana.pedir('POST', ruta, d); expect(r.datos).toHaveProperty('id'); };
    await crear('/ingresos', { nombre: 'Salario', monto: 50000000, quincena: 1, dia: 15, desde: '2026-01', activo: true });
    await crear('/gastos-fijos', { nombre: 'Alquiler', categoria_id: null, sobre: false, monto: 10000000, quincena: 1, dia: 1, monto2: 5000000, dia2: 20, activo: true });
    await crear('/gastos-fijos', { nombre: 'Súper', categoria_id: categoria, sobre: true, monto: 8000000, quincena: 1, dia: 1, activo: true });
    await crear('/deudas', { nombre: 'Carro', monto_inicial: 120000000, saldo: 120000000, tasa: 12, cuota: 3000000, dia: 10, inicio: '2026-01-01', en_presupuesto: true, activo: true });
    await crear('/ahorros', { nombre: 'Viaje', meta: 24000000, cuota: 1000000, frecuencia: 'quincenal', dia1: 15, dia2: 28, inicio: `${mes}-01`, fin: `${sumarMeses(mes, 11)}-28`, activo: true });
    expect((await ana.pedir('POST', '/meses', { mes })).estado).toBe(201);
    expect((await ana.pedir('POST', '/meses', { mes })).estado).toBe(409);
    await recargar();
    expect(datos.partidas).toHaveLength(7);
    expect(datos.resumen.plan).toEqual({ ingresos: 50000000, gastos: 26000000, ahorros: 2000000, resultado: 22000000 });
    expect((await ana.pedir('POST', `/meses/${mes}/catalogo`)).datos.cantidad).toBe(0);
  });
  it('pagar y deshacer una deuda mueve el saldo', async () => {
    const id = partida('Carro').id;
    await ana.pedir('POST', `/partidas/${id}/registro`, { fecha: hoy(), monto: 3000000, cuenta_id: null, completo: true });
    let deuda = (await ana.pedir('GET', '/deudas')).datos[0];
    expect(deuda.saldo).toBe(120000000 - (3000000 - 1200000));
    await recargar();
    expect(partida('Carro')).toMatchObject({ real: 3000000, hecho: true });
    await ana.pedir('DELETE', `/partidas/${id}/registro`);
    deuda = (await ana.pedir('GET', '/deudas')).datos[0];
    expect(deuda).toMatchObject({ saldo: 120000000, pagos: [] });
    // Borrar el pago desde el detalle hace lo mismo: la línea queda pendiente y la deuda vuelve a subir.
    await ana.pedir('POST', `/partidas/${id}/registro`, { fecha: hoy(), monto: 3000000, cuenta_id: null, completo: true });
    await recargar();
    expect((await ana.pedir('DELETE', `/movimientos/${datos.movimientos.find((m: Json) => m.partida_id === id).id}`)).estado).toBe(200);
    await recargar();
    expect(partida('Carro')).toMatchObject({ real: 0, hecho: false });
    expect((await ana.pedir('GET', '/deudas')).datos[0]).toMatchObject({ saldo: 120000000, pagos: [] });
  });
  it('depositar el ahorro marca la cuota', async () => {
    const id = datos.partidas.find((p: Json) => p.tipo === 'ahorro' && p.quincena === 1).id;
    expect((await ana.pedir('POST', `/partidas/${id}/registro`, { fecha: hoy(), monto: 1500000, completo: true })).estado).toBe(201);
    const viaje = (await ana.pedir('GET', '/ahorros')).datos[0];
    expect(viaje.saldo).toBe(1500000);
    expect(viaje.cuotas[0].pagado).toBe(1000000);
    expect((await ana.pedir('POST', `/ahorros/${viaje.id}/movimientos`, { fecha: hoy(), monto: -1500001 })).estado).toBe(422);
  });
  it('cada movimiento sale en su línea o como extra, con su detalle', async () => {
    const anotar = async (d: Json) => (await ana.pedir('POST', '/movimientos', { tipo: 'gasto', fecha: hoy(), monto: 100000, moneda: 'CRC', cuenta_id: null, ...d })).datos.id as number;
    const ids = [await anotar({ comercio: 'Feria', categoria_id: categoria }), await anotar({ comercio: 'Taxi', categoria_id: null }), await anotar({ comercio: 'Aparte', en_presupuesto: false })];
    const antes = datos.resumen.extra;
    // La lista de lo que va aparte no repite lo que ya está en el presupuesto.
    const lista = async (filtro: string) => (await ana.pedir('GET', `/movimientos?${filtro}`)).datos;
    const solos = await lista('aparte=1&buscar=Aparte');
    expect(solos).toMatchObject({ cantidad: 1, gasto: 100000 });
    expect((await lista('aparte=1')).filas.some((m: Json) => m.id === ids[0] || m.id === ids[1])).toBe(false);
    expect((await lista('buscar=Feria')).cantidad).toBe(1);
    // Cargado a un mes que aún no tiene presupuesto: no se ve en otra parte, así que sale aquí.
    const suelto = await anotar({ comercio: 'Sin plan', fecha: '2025-01-10', en_presupuesto: true, presupuesto: '2025-01' });
    expect((await lista('aparte=1&buscar=Sin plan')).filas.map((m: Json) => m.id)).toEqual([suelto]);
    ids.push(suelto);
    await recargar();
    const [feria, taxi, aparte] = ids.map((id) => datos.movimientos.find((m: Json) => m.id === id && m.tipo === 'gasto'));
    expect(feria).toMatchObject({ nombre: 'Feria', partida_id: partida('Súper').id });
    expect(taxi).toMatchObject({ nombre: 'Taxi', monto: 100000, partida_id: null });
    expect(aparte).toBeUndefined();
    expect(datos.resumen.extra).toBe(antes + 100000);
    // Al pasarlo a una línea deja de ser extra.
    await ana.pedir('PUT', `/movimientos/${taxi.id}`, { tipo: 'gasto', fecha: hoy(), monto: 100000, moneda: 'CRC', cuenta_id: null, comercio: 'Taxi', partida_id: partida('Alquiler').id });
    await recargar();
    expect(datos.movimientos.find((m: Json) => m.id === taxi.id).partida_id).toBe(partida('Alquiler').id);
    expect(datos.resumen.extra).toBe(antes);
    for (const id of ids) await ana.pedir('DELETE', `/movimientos/${id}`);
    await recargar();
  });
  it('mes cerrado no se toca', async () => {
    await ana.pedir('PATCH', `/meses/${mes}`, { cerrado: true });
    expect((await ana.pedir('POST', `/partidas/${partida('Alquiler').id}/registro`, { fecha: hoy(), monto: 100, completo: true })).estado).toBe(409);
    await ana.pedir('PATCH', `/meses/${mes}`, { cerrado: false });
  });

  describe('Atajos de iPhone', () => {
    let llave: string;
    const enviar = async (cuerpo: unknown, token = llave) => {
      const r = await app.request('/api/v1/transacciones', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) });
      return { estado: r.status, datos: await r.json() as Json };
    };
    it('exige una llave válida', async () => {
      expect((await enviar({ monto: '1' }, 'cau_mala')).estado).toBe(401);
      llave = (await ana.pedir('POST', '/llaves', { nombre: 'iPhone' })).datos.token;
      expect(JSON.stringify((await ana.pedir('GET', '/llaves')).datos)).not.toContain(llave);
    });
    it('un atajo ejecutado a mano llega vacío: se anota como prueba y no crea una compra', async () => {
      const antes = (await ana.pedir('GET', '/wallet?estado=pendiente')).datos.length;
      const r = await enviar({ monto: '', comercio: '', tarjeta: null });
      expect([r.estado, r.datos.ok]).toEqual([200, true]);
      expect((await ana.pedir('GET', '/wallet?estado=pendiente')).datos).toHaveLength(antes);
      expect((await enviar({ monto: '', comercio: 'Súper' })).estado).toBe(422);
    });
    it('registra la compra sin crear la tarjeta y no duplica', async () => {
      const compra = { monto: '₡12.500,00', comercio: 'MAXI PALI 123', tarjeta: 'Visa Oro 4321' };
      const r = await enviar(compra);
      expect(r.estado).toBe(201);
      expect(r.datos.mensaje).toContain('por aprobar');
      expect((await enviar(compra)).datos.repetido).toBe(true);
      expect((await enviar({ ...compra, monto: '₡99,00', id: 'a1' })).estado).toBe(201);
      expect((await enviar({ ...compra, monto: '₡99,00', id: 'a1' })).estado).toBe(200);
      const cuentas = async () => (await ana.pedir('GET', '/cuentas')).datos as Json[];
      expect((await cuentas()).some((c) => c.nombre.includes('4321'))).toBe(false);
      const compras = async () => (await ana.pedir('GET', '/wallet')).datos as Json[];
      expect((await compras())[0]).toMatchObject({ tarjeta: 'Visa Oro 4321', cuenta_id: null, moneda_indicada: 1, monto_texto: '₡99,00' });
      // Al registrar la tarjeta con sus últimos 4 dígitos, las compras que la esperaban la encuentran.
      const { id } = (await ana.pedir('POST', '/cuentas', { nombre: 'La dorada', tipo: 'credito', ultimos4: '4321', activo: true })).datos;
      expect((await compras()).map((w) => w.cuenta_id)).toEqual([id, id]);
    });
    it('no cuenta hasta aprobarla; se asigna a una línea, a otro mes, como extra o a ninguno', async () => {
      const real = async () => { await recargar(); return partida('Súper').real; };
      const porAprobar = async () => (await ana.pedir('GET', '/wallet')).datos;
      const antes = await real();
      let [a, b] = await porAprobar();
      expect((await ana.pedir('GET', '/pendientes')).datos.por_aprobar).toBe(2);
      expect((await ana.pedir('GET', '/movimientos?origen=atajo')).datos.cantidad).toBe(0);
      const aprobar = (w: Json, d: Json) => ana.pedir('POST', `/wallet/${w.id}/aprobar`, { comercio: w.comercio, cuenta_id: w.cuenta_id, ...d });
      expect((await eva2.pedir('POST', `/wallet/${a.id}/aprobar`, { comercio: 'x', en_presupuesto: false })).estado).toBe(404);
      expect((await aprobar(a, { partida_id: partida('Súper').id, recordar: true })).estado).toBe(201);
      expect((await aprobar(a, { partida_id: partida('Súper').id })).estado).toBe(409);
      expect(await real()).toBe(antes + a.monto);
      const conUna = antes + a.monto;
      // Rechazar no cuenta, y la misma compra no vuelve a entrar.
      expect((await ana.pedir('POST', `/wallet/${b.id}/rechazar`)).estado).toBe(200);
      expect(await porAprobar()).toHaveLength(0);
      expect((await ana.pedir('GET', '/wallet?estado=rechazada')).datos).toHaveLength(1);
      expect((await ana.pedir('POST', `/wallet/${b.id}/recuperar`)).estado).toBe(200);
      expect((await aprobar((await porAprobar())[0], { en_presupuesto: false, categoria_id: categoria })).estado).toBe(201);
      expect(await real()).toBe(antes + a.monto);
      // Aprende el comercio, pero siempre espera aprobación.
      const r = await enviar({ monto: 5000, comercio: 'Maxi Pali 987', tarjeta: 'visa oro 4321' });
      expect(r.datos.categoria).toBe('Supermercado');
      [a] = await porAprobar();
      expect(a.categoria_id).toBe(categoria);
      const siguiente = sumarMeses(mes, 1);
      await ana.pedir('POST', '/meses', { mes: siguiente });
      expect((await ana.pedir('GET', '/meses/destinos')).datos.map((x: Json) => x.mes)).toEqual([mes, siguiente]);
      expect((await aprobar(a, { presupuesto: siguiente })).estado).toBe(201);
      expect(await real()).toBe(conUna); // el mes en curso no se movió
      const otro = (await ana.pedir('GET', `/meses/${siguiente}`)).datos;
      expect(otro.resumen.real.gastos).toBe(500000);
      expect((await ana.pedir('GET', `/movimientos?plan=${siguiente}`)).datos.cantidad).toBe(1);
      expect((await ana.pedir('GET', `/movimientos?mes=${siguiente}`)).datos.cantidad).toBe(0);
      // Un mes cerrado no recibe nada nuevo.
      await ana.pedir('PATCH', `/meses/${siguiente}`, { cerrado: true });
      await enviar({ monto: 70, comercio: 'Kiosco Z' });
      [a] = await porAprobar();
      expect((await aprobar(a, { presupuesto: siguiente })).estado).toBe(409);
      await ana.pedir('POST', `/wallet/${a.id}/rechazar`);
      await ana.pedir('PATCH', `/meses/${siguiente}`, { cerrado: false });
      await ana.pedir('DELETE', `/meses/${siguiente}`);
    });
    it('explica los datos inválidos', async () => {
      expect((await enviar({ monto: 'nada' })).datos.error).toContain('monto');
      expect((await enviar({ monto: 1, fecha: 'ayer' })).estado).toBe(422);
    });
    it('acepta campos en inglés y anota lo que llega, bien o mal', async () => {
      expect((await enviar({ Amount: '₡700,00', Merchant: 'Kiosco', Card: 'Visa Oro 4321' })).estado).toBe(201);
      expect((await enviar({ Amount: 'x', Merchant: 'Kiosco Malo' })).estado).toBe(422);
      const r = (await ana.pedir('GET', '/llaves/recepciones')).datos;
      expect(r[0]).toMatchObject({ ok: 0, comercio: 'Kiosco Malo' });
      expect(r[1]).toMatchObject({ ok: 1, comercio: 'Kiosco', tarjeta: 'Visa Oro 4321' });
      expect((await eva2.pedir('GET', '/llaves/recepciones')).datos).toEqual([]);
    });
    it('un pago que el banco rechazó no se registra, aunque traiga monto y comercio', async () => {
      const pendientes = async () => (await ana.pedir('GET', '/wallet')).datos.length;
      const antes = await pendientes();
      const compra = { monto: '₡8.000,00', comercio: 'Ferretería', tarjeta: 'Visa Oro 4321' };
      for (const extra of [{ estado: 'Rechazada' }, { nombre: 'Pago declinado' }, { Status: 'Declined' }, { monto: 'Rechazado' }]) {
        const r = await enviar({ ...compra, ...extra });
        expect([r.estado, r.datos.rechazado]).toEqual([200, true]);
      }
      expect(await pendientes()).toBe(antes);
      expect((await ana.pedir('GET', '/llaves/recepciones')).datos[0].detalle).toBe('Pago rechazado, no se registró: Ferretería');
      // El intento que sí pasó entra normalmente, y se ve lo que mandó Wallet.
      expect((await enviar({ ...compra, nombre: 'Ferretería Centro' })).estado).toBe(201);
      expect((await ana.pedir('GET', '/llaves/recepciones')).datos[0].detalle).toContain('Wallet indicó: Ferretería Centro');
      const [w] = (await ana.pedir('GET', '/wallet')).datos.filter((x: Json) => x.comercio === 'Ferretería');
      await ana.pedir('POST', `/wallet/${w.id}/rechazar`);
    });
    it('una cuenta bloqueada pierde la llave', async () => {
      const id = (await jefa.pedir('GET', '/admin')).datos.usuarios.find((u: Json) => u.nombre === 'Ana').id;
      await jefa.pedir('PUT', `/admin/usuarios/${id}`, { estado: 'bloqueado' });
      expect((await enviar({ monto: 1 })).estado).toBe(401);
      expect((await ana.pedir('GET', '/movimientos')).estado).toBe(401);
      await jefa.pedir('PUT', `/admin/usuarios/${id}`, { estado: 'activo' });
      await ana.pedir('POST', '/acceso/entrar', { correo: 'ana@prueba.test', clave });
    });
  });

  it('Wallet en otra moneda: se ve como llegó, se corrige y se cobra en la de la tarjeta', async () => {
    const llave = (await ana.pedir('POST', '/llaves', { nombre: 'otro' })).datos.token;
    const enviar = async (cuerpo: Json) => (await app.request('/api/v1/transacciones', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${llave}` }, body: JSON.stringify(cuerpo) })).status;
    await ana.pedir('PUT', '/tasas/USD', { automatica: false, compra: 500, venta: 520 });
    const tarjeta = (await ana.pedir('POST', '/cuentas', { nombre: 'Azul', tipo: 'credito', ultimos4: '3222', saldo: 0, activo: true })).datos.id;
    expect(await enviar({ monto: '10.00', comercio: 'Tienda USA', tarjeta: 'Mastercard 4111 1111 1111 3222' })).toBe(201);
    const [w] = (await ana.pedir('GET', '/wallet')).datos;
    expect(w).toMatchObject({ tarjeta: 'Mastercard 3222', cuenta_id: tarjeta, moneda: 'CRC', moneda_indicada: 0 });
    const { id } = (await ana.pedir('POST', `/wallet/${w.id}/aprobar`, { comercio: w.comercio, cuenta_id: tarjeta, moneda: 'USD', cobrado: 5150_00, en_presupuesto: false })).datos;
    const { movimiento } = (await ana.pedir('GET', `/movimientos/${id}`)).datos;
    expect(movimiento).toMatchObject({ monto: 10_00, moneda: 'USD', monto_crc: 5150_00, monto_cuenta: null });
    const saldo = async (x: number) => (await ana.pedir('GET', '/cuentas')).datos.find((c: Json) => c.id === x).saldo;
    expect(await saldo(tarjeta)).toBe(-5150_00);
    // La que ella misma señala queda aprendida.
    expect(await enviar({ monto: '₡50,00', comercio: 'Kiosco Q', tarjeta: 'Tarjeta rara' })).toBe(201);
    const rara = (await ana.pedir('GET', '/wallet')).datos.find((x: Json) => x.tarjeta === 'Tarjeta rara');
    await ana.pedir('POST', `/wallet/${rara.id}/aprobar`, { comercio: 'Kiosco Q', cuenta_id: tarjeta, recordar_tarjeta: true, en_presupuesto: false });
    await enviar({ monto: '₡60,00', comercio: 'Kiosco Q', tarjeta: 'tarjeta RARA' });
    const nueva = (await ana.pedir('GET', '/wallet')).datos.find((x: Json) => x.tarjeta === 'tarjeta RARA');
    expect(nueva.cuenta_id).toBe(tarjeta);
    await ana.pedir('POST', `/wallet/${nueva.id}/rechazar`);
  });

  it('cuentas y tarjetas: ligadas, en otra moneda y sin números completos', async () => {
    const crear = (d: Json) => ana.pedir('POST', '/cuentas', { activo: true, ...d });
    const saldo = async (x: number) => (await ana.pedir('GET', '/cuentas')).datos.find((c: Json) => c.id === x).saldo;
    const mover = (d: Json) => ana.pedir('POST', '/movimientos', { fecha: hoy(), en_presupuesto: false, ...d });
    expect((await crear({ nombre: 'Visa 4111 1111 1111 1111', tipo: 'credito' })).estado).toBe(422);
    expect((await crear({ nombre: 'Larga', tipo: 'credito', ultimos4: '12345' })).estado).toBe(422);
    const banco = (await crear({ nombre: 'Ahorros', tipo: 'cuenta', saldo: 1000_00 })).datos.id;
    const debito = (await crear({ nombre: 'Débito', tipo: 'debito', banco_id: banco, saldo: 5_00 })).datos.id;
    const credito = (await crear({ nombre: 'Crédito', tipo: 'credito', banco_id: banco, saldo: 0 })).datos.id;
    expect((await crear({ nombre: 'Mal ligada', tipo: 'debito', banco_id: credito })).estado).toBe(422);
    expect((await eva2.pedir('POST', '/cuentas', { nombre: 'Ajena', tipo: 'debito', banco_id: banco, activo: true })).estado).toBe(422);
    expect(await saldo(debito)).toBeNull(); // usa el de la cuenta
    expect((await ana.pedir('PUT', `/cuentas/${debito}/saldo`, { saldo: 1 })).estado).toBe(409);
    await mover({ tipo: 'gasto', monto: 100_00, cuenta_id: debito });
    await mover({ tipo: 'gasto', monto: 200_00, cuenta_id: credito });
    expect([await saldo(banco), await saldo(credito)]).toEqual([900_00, -200_00]);
    expect((await ana.pedir('GET', `/movimientos?cuenta=${banco}`)).datos).toMatchObject({ cantidad: 1, entro: 0, salio: 100_00 });
    expect((await ana.pedir('DELETE', `/cuentas/${banco}`)).estado).toBe(409);
    // Cuenta en dólares: cada lado en su moneda.
    const dolares = (await crear({ nombre: 'Dólares', tipo: 'cuenta', moneda: 'USD', saldo: 100_00 })).datos.id;
    await mover({ tipo: 'gasto', monto: 5000_00, moneda: 'CRC', cuenta_id: dolares }); // a 500 la compra: 10 dólares
    expect(await saldo(dolares)).toBe(90_00);
    await mover({ tipo: 'transferencia', monto: 20_00, moneda: 'USD', cuenta_id: dolares, cuenta_destino_id: banco, recibido: 10100_00 });
    expect([await saldo(dolares), await saldo(banco)]).toEqual([70_00, 11000_00]);
    expect((await ana.pedir('DELETE', '/tasas/USD')).estado).toBe(409);
    expect((await ana.pedir('PUT', `/cuentas/${dolares}`, { nombre: 'Dólares', tipo: 'cuenta', moneda: 'CRC', activo: true })).estado).toBe(409);
  });

  it('deudas sin saber la tasa: manda el saldo que la persona ve', async () => {
    const { id } = (await ana.pedir('POST', '/deudas', { nombre: 'Refrigeradora', acreedor: 'Tienda', saldo: 100_00, cuota: 20_00, dia: 5, inicio: hoy(), tasa_sabida: false, tasa: 30, en_presupuesto: false, activo: true })).datos;
    const ver = async () => (await ana.pedir('GET', '/deudas')).datos.find((d: Json) => d.id === id);
    expect(await ver()).toMatchObject({ monto_inicial: 100_00, tasa: 0, tasa_sabida: 0 });
    const pagar = (d: Json) => ana.pedir('POST', `/deudas/${id}/pagos`, { fecha: hoy(), monto: 20_00, ...d });
    expect((await pagar({ queda: 85_00 })).estado).toBe(201);
    let d = await ver();
    expect([d.saldo, d.pagos[0].capital, d.pagos[0].interes]).toEqual([85_00, 15_00, 5_00]);
    expect((await pagar({ queda: 10_00 })).estado).toBe(422);
    expect((await ana.pedir('PATCH', `/deudas/${id}`, { saldo: 80_00 })).estado).toBe(200);
    expect((await ana.pedir('PATCH', `/deudas/${id}`, { forma: 'presupuesto' })).estado).toBe(200);
    expect((await ana.pedir('PATCH', `/deudas/${id}`, { nombre: 'x' })).estado).toBe(422);
    expect((await eva2.pedir('PATCH', `/deudas/${id}`, { saldo: 1 })).estado).toBe(404);
    await ana.pedir('DELETE', `/deudas/pagos/${d.pagos[0].id}`);
    d = await ver();
    expect([d.saldo, d.en_presupuesto]).toEqual([95_00, 1]);
    expect((await ana.pedir('POST', '/deudas', { nombre: 'Nada', saldo: 0, cuota: 0, dia: 1, inicio: hoy(), en_presupuesto: false, activo: true })).estado).toBe(422);
    await ana.pedir('DELETE', `/deudas/${id}`);
  });

  it('préstamos de planilla: cada salario los rebaja y anota el pago una sola vez', async () => {
    const [anio, m] = sumarMeses(mes, -3).split('-').map(Number);
    const { id } = (await ana.pedir('POST', '/deudas', { nombre: 'Personal', acreedor: 'Junta', saldo: 500_000_00, cuota: 50_000_00, dia: 28, inicio: `${sumarMeses(mes, -6)}-01`, tasa_sabida: true, tasa: 12, en_presupuesto: true, en_planilla: true, activo: true })).datos;
    const ver = async () => (await ana.pedir('GET', '/deudas')).datos.find((d: Json) => d.id === id);
    expect(await ver()).toMatchObject({ en_planilla: 1, en_presupuesto: 0 }); // nunca se cuenta dos veces
    expect((await ana.pedir('GET', '/salarios')).datos.deudas.map((d: Json) => d.id)).toEqual([id]);
    const cuerpo = (valor: number, activo = true, dia = 28, empresa_id = empresa) => ({ empresa_id, anio, mes: m, fecha_pago: `${sumarMeses(mes, -3)}-${dia}`, entrada: { base: 800_000, otros_ingresos: 0, otras_deducciones: 0, primera: null, rubros: {}, deudas: [{ id, activo, valor }] } });
    const salario = (await ana.pedir('POST', '/salarios', cuerpo(50_000))).datos.id;
    const colilla = async () => (await ana.pedir('GET', '/salarios')).datos.salarios.find((s: Json) => s.id === salario);
    const con = await colilla();
    expect(con.voluntarias).toBe(50_000_00);
    expect(con.bruto - con.de_ley - con.voluntarias).toBe(con.neto);
    expect(con.componentes.find((c: Json) => c.deuda_id === id)).toMatchObject({ nombre: 'Personal, Junta', monto: 50_000 });
    let d = await ver();
    const interes = 5_000_00; // sin escoger otra cosa, la tasa anual entre 12
    expect([d.saldo, d.pagos.length, d.pagos[0].interes]).toEqual([450_000_00 + interes, 1, interes]);
    // Guardarlo igual no repite el pago; el pago no se borra desde la deuda.
    expect((await ana.pedir('PUT', `/salarios/${salario}`, cuerpo(50_000))).estado).toBe(200);
    expect((await ver()).saldo).toBe(450_000_00 + interes);
    expect((await ana.pedir('DELETE', `/deudas/pagos/${d.pagos[0].id}`)).estado).toBe(409);
    expect((await ana.pedir('PUT', `/salarios/${salario}`, cuerpo(60_000))).estado).toBe(200);
    d = await ver();
    expect([d.saldo, d.pagos.length]).toEqual([440_000_00 + interes, 1]);
    // Nadie rebaja una deuda ajena y un error no deja nada a medias.
    expect((await eva2.pedir('POST', '/salarios', cuerpo(1, true, 28, empresaEva))).estado).toBe(422);
    expect((await eva2.pedir('POST', '/salarios', { ...cuerpo(1), entrada: { ...cuerpo(1).entrada, deudas: [] } })).estado).toBe(422); // tampoco con la empresa de otra persona
    expect((await eva2.pedir('GET', '/salarios')).datos.salarios).toEqual([]);
    expect((await ana.pedir('PUT', `/salarios/${salario}`, cuerpo(60_000, false))).estado).toBe(200);
    d = await ver();
    expect([d.saldo, d.pagos.length]).toEqual([500_000_00, 0]);
    await ana.pedir('PUT', `/salarios/${salario}`, cuerpo(50_000));
    expect((await ana.pedir('DELETE', `/salarios/${salario}`)).estado).toBe(200);
    expect((await ver()).saldo).toBe(500_000_00);
    // En el presupuesto entra; al pasarla a planilla sale si no se ha pagado.
    await ana.pedir('PATCH', `/deudas/${id}`, { forma: 'presupuesto' });
    await ana.pedir('POST', `/meses/${mes}/catalogo`);
    const enMes = async () => (await ana.pedir('GET', `/meses/${mes}`)).datos.partidas.filter((p: Json) => p.tipo === 'deuda' && p.ref_id === id).length;
    expect(await enMes()).toBe(1);
    expect((await ana.pedir('PATCH', `/deudas/${id}`, { forma: 'planilla' })).estado).toBe(200);
    expect(await enMes()).toBe(0);
    expect((await ana.pedir('DELETE', `/deudas/${id}`)).estado).toBe(200);
  });

  it('perfil: colones solo si los pide y el recorrido una sola vez', async () => {
    expect((await eva2.pedir('GET', '/perfil')).datos.colones).toBe(true);
    await eva2.pedir('PUT', '/tasas/USD', { compra: 500, venta: 510 });
    await eva2.pedir('PUT', '/perfil/moneda', { moneda: 'USD' });
    expect((await eva2.pedir('GET', '/perfil')).datos.colones).toBe(false);
    await eva2.pedir('PUT', '/perfil/colones', { usar: true });
    expect((await eva2.pedir('GET', '/perfil')).datos.colones).toBe(true);
    await eva2.pedir('PUT', '/perfil/colones', { usar: false });
    await eva2.pedir('PUT', '/perfil/moneda', { moneda: 'CRC' });
    await eva2.pedir('DELETE', '/tasas/USD');
    expect((await eva2.pedir('GET', '/pendientes')).datos.recorrido).toBe(true);
    expect((await eva2.pedir('PUT', '/perfil/recorrido')).estado).toBe(200);
    expect((await eva2.pedir('GET', '/pendientes')).datos.recorrido).toBe(false);
    expect((await ana.pedir('GET', '/pendientes')).datos.recorrido).toBe(true);
  });

  it('interés por los días del mes, si la deuda lo dice, y la póliza no baja la deuda', async () => {
    // Montos ficticios; el interés es saldo × tasa × días del mes / 365, sin redondear hacia arriba.
    const base = { nombre: 'Con póliza', acreedor: 'Junta', saldo: 1_000_000_00, cuota: 30_000_00, dia: 28, inicio: '2024-01-01', tasa_sabida: true, tasa: 10, en_presupuesto: false, en_planilla: true, por_dias: true, activo: true };
    expect((await ana.pedir('POST', '/deudas', { ...base, cargo: 30_000_00 })).estado).toBe(422);
    const { id } = (await ana.pedir('POST', '/deudas', { ...base, cargo: 1_500_00 })).datos;
    const salario = (mes: number, dia: string) => ana.pedir('POST', '/salarios', { empresa_id: empresa, anio: 2025, mes, fecha_pago: dia, entrada: { base: 800_000, otros_ingresos: 0, otras_deducciones: 0, primera: null, rubros: {}, deudas: [{ id, activo: true, valor: 30_000 }] } });
    const a = (await salario(2, '2025-02-28')).datos.id;
    const ver = async () => (await ana.pedir('GET', '/deudas')).datos.find((d: Json) => d.id === id);
    const interes = Math.floor(1_000_000_00 * 10 * 28 / 36500);
    expect(await ver()).toMatchObject({ saldo: 1_000_000_00 - (30_000_00 - 1_500_00 - interes), pagos: [{ interes: interes + 1_500_00 }] });
    await ana.pedir('DELETE', `/salarios/${a}`);
    expect((await ver()).saldo).toBe(1_000_000_00);
    await ana.pedir('DELETE', `/deudas/${id}`);
  });

  it('abonos extraordinarios: bajan solo el saldo y el plan se guarda aparte', async () => {
    const { id } = (await ana.pedir('POST', '/deudas', { nombre: 'Para adelantar', acreedor: '', saldo: 1_000_000_00, cuota: 60_000_00, cargo: 1_000_00, dia: 1, inicio: `${sumarMeses(mes, -2)}-01`, tasa_sabida: true, tasa: 12, en_presupuesto: false, activo: true })).datos;
    const ver = async () => (await ana.pedir('GET', '/deudas')).datos.find((d: Json) => d.id === id);
    const abonar = (d: Json) => ana.pedir('POST', `/deudas/${id}/pagos`, { fecha: hoy(), extra: true, ...d });
    expect((await ana.pedir('PATCH', `/deudas/${id}`, { extra: 25_000_00 })).estado).toBe(200);
    expect((await eva2.pedir('PATCH', `/deudas/${id}`, { extra: 1 })).estado).toBe(404);
    expect((await abonar({ monto: 100_000_00 })).estado).toBe(201);
    expect(await ver()).toMatchObject({ extra: 25_000_00, cuota: 60_000_00, saldo: 900_000_00, pagos: [{ extra: 1, interes: 0, capital: 100_000_00 }] });
    // El abono no cuenta como la cuota del mes: se sigue avisando que falta.
    if (hoy().slice(8) !== '01') expect((await ana.pedir('GET', '/inicio')).datos.avisos.map((a: Json) => a.clave)).toContain(`deuda:${id}`);
    expect((await abonar({ monto: 900_001_00 })).estado).toBe(422);
    expect((await abonar({ monto: 50_000_00, interes: 2_000_00 })).estado).toBe(201);
    expect((await ver()).saldo).toBe(852_000_00);
    for (const p of (await ver()).pagos) await ana.pedir('DELETE', `/deudas/pagos/${p.id}`);
    expect((await ver()).saldo).toBe(1_000_000_00);
    await ana.pedir('DELETE', `/deudas/${id}`);
  });

  it('avisos del inicio: deuda sin pago, ahorro atrasado y préstamo sin abonos', async () => {
    const previo = sumarMeses(mes, -2);
    const deuda = (await ana.pedir('POST', '/deudas', { nombre: 'Tele', acreedor: '', saldo: 100_00, cuota: 1_00, dia: 1, inicio: `${previo}-01`, tasa_sabida: true, tasa: 60, en_presupuesto: false, activo: true })).datos.id;
    const deudor = (await ana.pedir('POST', '/prestamos/deudores', { nombre: 'Beto' })).datos.id;
    const prestamo = (await ana.pedir('POST', '/prestamos', { deudor_id: deudor, concepto: 'Moto', monto: 100_00, inicio: sumarDias(hoy(), -70) })).datos.id;
    const ahorro = (await ana.pedir('POST', '/ahorros', { nombre: 'Marchamo', meta: 0, cuota: 10_00, frecuencia: 'mensual', dia1: 1, dia2: 28, inicio: `${previo}-01`, fin: `${mes}-28`, activo: true })).datos.id;
    const avisos = async (p = ana) => (await p.pedir('GET', '/inicio')).datos.avisos as Json[];
    const claves = (await avisos()).map((a) => a.clave);
    expect(claves).toEqual(expect.arrayContaining([`interes:${deuda}`, `cobro:${prestamo}`, `ahorro:${ahorro}`]));
    if (hoy().slice(8) !== '01') expect(claves).toContain(`deuda:${deuda}`);
    expect((await avisos(eva2)).some((a) => a.clave.endsWith(`:${deuda}`))).toBe(false);
    for (const ruta of [`/prestamos/${prestamo}`, `/prestamos/deudores/${deudor}`, `/ahorros/${ahorro}`]) expect((await ana.pedir('DELETE', ruta)).estado, ruta).toBe(200);
    await ana.pedir('DELETE', `/deudas/${deuda}`);
  });

  it('perfil: datos personales y moneda principal, cada quien los suyos', async () => {
    const datos = { nombre: 'Ana', cedula: '1-1111-1111', como_pagar: 'SINPE' };
    expect((await ana.pedir('PUT', '/perfil', datos)).estado).toBe(200);
    expect((await ana.pedir('GET', '/perfil')).datos).toMatchObject({ cedula: '1-1111-1111', moneda: 'CRC' });
    expect((await ana.pedir('PUT', '/perfil/moneda', { moneda: 'JPY' })).estado).toBe(422);
    expect((await ana.pedir('PUT', '/perfil/moneda', { moneda: 'USD' })).estado).toBe(200);
    expect((await eva2.pedir('GET', '/perfil')).datos).toMatchObject({ cedula: '', moneda: 'CRC' });
    await ana.pedir('PUT', '/perfil/moneda', { moneda: 'CRC' });
  });

  it('listas: por mes y con el lugar de cada compra', async () => {
    const otro = sumarMeses(mes, -1);
    const id = (await ana.pedir('POST', '/listas', { nombre: 'Feria', lugar: 'Súper', periodo: otro })).datos.id;
    const art = async (nombre: string, precio: number, lugar = '') => (await ana.pedir('POST', `/listas/${id}/articulos`, { nombre, precio, en_canasto: true, lugar })).datos.id;
    await art('Pan', 1000_00); const tomate = await art('Tomate', 500_00, 'Feria');
    expect((await ana.pedir('POST', `/listas/${id}/pagar`, { monto: 1600_00, fecha: hoy(), en_presupuesto: false })).estado).toBe(200);
    const lugares = async () => (await ana.pedir('GET', `/listas/lugares?mes=${otro}`)).datos;
    expect((await lugares()).lugares).toEqual([{ lugar: 'Súper', total: 1100_00 }, { lugar: 'Feria', total: 500_00 }]);
    // Después de pagar solo se corrige el lugar.
    expect((await ana.pedir('PATCH', `/listas/${id}/articulos/${tomate}`, { lugar: '' })).estado).toBe(200);
    expect((await ana.pedir('PATCH', `/listas/${id}`, { lugar: 'Mercado' })).estado).toBe(200);
    expect(await lugares()).toMatchObject({ lugares: [{ lugar: 'Mercado', total: 1600_00 }], usados: ['Mercado'] });
    expect((await ana.pedir('PATCH', `/listas/${id}`, { nombre: 'x' })).estado).toBe(422);
    expect((await eva2.pedir('PATCH', `/listas/${id}`, { lugar: 'x' })).estado).toBe(404);
    expect((await eva2.pedir('PATCH', `/listas/${id}/articulos/${tomate}`, { lugar: 'x' })).estado).toBe(404);
    expect((await eva2.pedir('GET', `/listas/lugares?mes=${otro}`)).datos).toEqual({ lugares: [], usados: [] });
    await ana.pedir('POST', `/listas/${id}/abrir`);
    await ana.pedir('DELETE', `/listas/${id}`);
  });

  it('nadie ve ni toca los datos de otra persona', async () => {
    for (const ruta of ['/movimientos', '/ingresos', '/deudas', '/ahorros', '/fondos', '/llaves']) {
      const d = (await eva2.pedir('GET', ruta)).datos;
      expect(d.filas ?? d, ruta).toEqual([]);
    }
    const deuda = (await ana.pedir('GET', '/deudas')).datos[0].id;
    const mov = (await ana.pedir('GET', '/movimientos')).datos.filas[0].id;
    expect((await eva2.pedir('DELETE', `/deudas/${deuda}`)).estado).toBe(404);
    expect((await eva2.pedir('DELETE', `/movimientos/${mov}`)).estado).toBe(404);
    expect((await eva2.pedir('DELETE', `/partidas/${partida('Alquiler').id}`)).estado).toBe(404);
    expect((await eva2.pedir('POST', `/partidas/${partida('Alquiler').id}/registro`, { fecha: hoy(), monto: 1, completo: true })).estado).toBe(404);
    expect((await eva2.pedir('POST', '/movimientos', { tipo: 'gasto', fecha: hoy(), monto: 100, categoria_id: categoria, en_presupuesto: true })).estado).toBe(422);
  });
});

it('salario: el servidor recalcula y lo lleva al plan', async () => {
  const [anio, m] = mes.split('-').map(Number);
  const { id } = (await ana.pedir('POST', '/salarios', { empresa_id: empresa, anio, mes: m, fecha_pago: `${mes}-28`, entrada: { base: 1000000, otros_ingresos: 0, otras_deducciones: 0, primera: null, rubros: {} } })).datos;
  const s = (await ana.pedir('GET', '/salarios')).datos.salarios[0];
  expect(s.bruto).toBe(100000000);
  expect(s.neto).toBe(100000000 - 10830000 - 820000);
  expect(s.primera + s.segunda).toBe(s.neto);
  expect((await ana.pedir('POST', `/salarios/${id}/al-plan`)).estado).toBe(200);
  await ana.pedir('POST', `/salarios/${id}/al-plan`);
  expect((await ana.pedir('GET', `/meses/${mes}`)).datos.partidas.filter((p: Json) => p.nombre.includes('planilla'))).toHaveLength(2);
  // Con otra forma de pago el neto se reparte entre los pagos del mes, sin dejar las líneas de antes.
  const enPlan = async () => (await ana.pedir('GET', `/meses/${mes}`)).datos.partidas.filter((p: Json) => p.nombre.includes('planilla'));
  for (const [forma, cuantos] of [['semanal', [4, 5]], ['mensual', [1]], ['quincenal', [2]]] as const) {
    await ana.pedir('PUT', '/perfil/pago', { forma, fecha: forma === 'semanal' ? `${mes}-04` : '' });
    await ana.pedir('POST', `/salarios/${id}/al-plan`);
    const lineas = await enPlan();
    expect(cuantos).toContain(lineas.length);
    expect(lineas.reduce((t: number, p: Json) => t + p.planeado, 0)).toBe(s.neto);
  }
});

it('empresas: rebajos por régimen, incentivos por sector y colillas separadas', async () => {
  const crear = async (d: Json) => (await ana.pedir('POST', '/empresas', { puesto: '', ...d })).datos.id as number;
  const ver = async (id: number, anio = 2025) => { const d = (await ana.pedir('GET', `/salarios?anio=${anio}`)).datos; return { e: d.empresas.find((x: Json) => x.id === id), salarios: d.salarios.filter((s: Json) => s.empresa_id === id), plan: d.en_plan }; };
  const activos = (e: Json) => e.rubros.filter((r: Json) => r.activo && r.clase === 'deduccion').map((r: Json) => r.nombre);
  const ucr = await crear({ nombre: 'ucr', sector: 'publica', pension: 'jupema' });
  const una = await crear({ nombre: 'UNA', sector: 'publica', pension: 'jupema' });
  const fundacion = await crear({ nombre: 'FUNDACION UCR', sector: 'privada', pension: 'jupema' });
  expect((await ver(ucr)).e).toMatchObject({ nombre: 'Universidad de Costa Rica (UCR)', pension: 'jupema' });
  expect(activos((await ver(ucr)).e)).toEqual(['CCSS Enfermedad y Maternidad', 'JUPEMA', 'Banco Popular', 'Junta UCR', 'Póliza Vida Magisterio']);
  expect(activos((await ver(una)).e)).toEqual(['CCSS Enfermedad y Maternidad', 'JUPEMA', 'Banco Popular', 'Póliza Vida Magisterio']);
  expect((await ver(fundacion)).e.pension).toBe('ccss'); // en lo privado siempre es la CCSS
  expect(activos((await ver(fundacion)).e)).toEqual(['CCSS Enfermedad y Maternidad', 'CCSS Invalidez, Vejez y Muerte', 'Banco Popular']);
  expect((await ana.pedir('POST', '/empresas', { nombre: 'Universidad Nacional', sector: 'publica', pension: 'ccss', puesto: '' })).estado).toBe(409);
  const corte = await crear({ nombre: 'poder judicial', sector: 'publica', pension: 'judicial' });
  expect((await ver(corte)).e).toMatchObject({ nombre: 'Poder Judicial', pension: 'judicial' });
  expect((await ver(corte)).e.rubros.filter((r: Json) => r.clase === 'deduccion').map((r: Json) => [r.nombre, r.valor])).toEqual([['CCSS Enfermedad y Maternidad', 5.5], ['Fondo de Pensiones Poder Judicial', 13], ['Comisión JUNAFO', 0.5], ['Banco Popular', 1]]);
  expect((await ana.pedir('POST', '/empresas', { nombre: 'X', sector: 'publica', pension: 'otra', puesto: '' })).estado).toBe(422);
  // El salario escolar solo existe en lo público, aunque se mande guardado.
  const incentivos = async (id: number) => (await ver(id)).e.incentivos.map((i: Json) => [i.id, i.activo]);
  expect(await incentivos(una)).toEqual([['aguinaldo', true], ['salario_escolar', true]]);
  expect(await incentivos(fundacion)).toEqual([['aguinaldo', true]]);
  expect((await ana.pedir('PUT', `/salarios/ajustes/${fundacion}`, (await ver(una)).e.ajustes)).estado).toBe(200);
  expect(await incentivos(fundacion)).toEqual([['aguinaldo', true]]);
  expect((await eva2.pedir('PUT', `/salarios/ajustes/${una}`, (await ver(una)).e.ajustes)).estado).toBe(404);
  // Al pasarse a la CCSS cambia la pensión y vuelve si se corrige.
  const editar = (id: number, d: Json) => ana.pedir('PUT', `/empresas/${id}`, { puesto: '', activo: true, ...d });
  await editar(una, { nombre: 'UNA', sector: 'publica', pension: 'ccss' });
  expect(activos((await ver(una)).e)).toEqual(['CCSS Enfermedad y Maternidad', 'CCSS Invalidez, Vejez y Muerte', 'Banco Popular']);
  await editar(una, { nombre: 'UNA', sector: 'publica', pension: 'jupema' });
  expect(activos((await ver(una)).e)).toHaveLength(4);
  // Cada empresa calcula con lo suyo y su aguinaldo no suma lo de otra.
  const pagar = async (empresa_id: number, base: number, m = 5, anio = 2025) => (await ana.pedir('POST', '/salarios', { empresa_id, anio, mes: m, fecha_pago: `${anio}-${String(m).padStart(2, '0')}-28`, entrada: { base, otros_ingresos: 0, otras_deducciones: 0, primera: null, rubros: {}, deudas: [] } })).datos.id;
  await pagar(una, 600_000); await pagar(fundacion, 240_000);
  expect((await ver(una)).salarios[0].de_ley).toBe(Math.round(600_000 * 14.5) + 19_970_00);
  expect((await ver(fundacion)).salarios[0].de_ley).toBe(Math.round(240_000 * 10.83));
  expect((await ver(una)).e.incentivos[0].bruto).toBe(50_000);
  expect((await ver(fundacion)).e.incentivos[0].bruto).toBe(20_000);
  // En el presupuesto cada una lleva sus líneas y repetirlo no las duplica.
  const [anio, m] = mes.split('-').map(Number) as [number, number];
  const lineas = async () => (await ana.pedir('GET', `/meses/${mes}`)).datos.partidas.filter((p: Json) => p.nombre.includes('(planilla)'));
  const antes = (await lineas()).length;
  const nuevo = await pagar(fundacion, 240_000, m, anio);
  for (let i = 0; i < 2; i += 1) expect((await ana.pedir('POST', `/salarios/${nuevo}/al-plan`)).estado).toBe(200);
  expect((await lineas()).length).toBe(antes + 2);
  expect((await lineas()).some((p: Json) => p.nombre === 'Salario I quincena de Fundación UCR (planilla)')).toBe(true);
  expect((await ver(fundacion)).plan).toContain(`${mes}:${fundacion}`);
  // Una deuda se rebaja solo en la empresa indicada.
  const deuda = (await ana.pedir('POST', '/deudas', { nombre: 'De planilla', acreedor: '', saldo: 10_000_00, cuota: 1_000_00, dia: 1, inicio: '2025-01-01', en_presupuesto: false, en_planilla: true, activo: true, empresa_id: una })).datos.id;
  const deLaDeuda = async () => (await ana.pedir('GET', '/salarios')).datos.deudas.find((x: Json) => x.id === deuda).empresa_id;
  expect(await deLaDeuda()).toBe(una);
  expect((await eva2.pedir('POST', '/deudas', { nombre: 'Ajena', acreedor: '', saldo: 1000, cuota: 100, dia: 1, inicio: '2025-01-01', en_presupuesto: false, en_planilla: true, activo: true, empresa_id: una })).estado).toBe(422);
  await ana.pedir('DELETE', `/deudas/${deuda}`);
  // Con salarios no se borra; sin ellos, sí.
  expect((await ana.pedir('DELETE', `/empresas/${una}`)).estado).toBe(409);
  expect((await eva2.pedir('DELETE', `/empresas/${ucr}`)).estado).toBe(404);
  expect((await ana.pedir('DELETE', `/empresas/${ucr}`)).estado).toBe(200);
  for (const s of [...(await ver(una)).salarios, ...(await ver(fundacion)).salarios]) await ana.pedir('DELETE', `/salarios/${s.id}`);
  for (const id of [una, fundacion]) expect((await ana.pedir('DELETE', `/empresas/${id}`)).estado).toBe(200);
  for (const p of (await lineas()).filter((x: Json) => x.nombre.includes('Fundación'))) await ana.pedir('DELETE', `/partidas/${p.id}`);
});

it('varios movimientos a la vez: categoría, cuenta y borrado, solo los propios', async () => {
  const nuevo = async (d: Json = {}) => (await ana.pedir('POST', '/movimientos', { tipo: 'gasto', fecha: '2025-03-10', monto: 100_00, moneda: 'CRC', cuenta_id: null, comercio: 'Lote', en_presupuesto: false, ...d })).datos.id as number;
  const cuenta = (await ana.pedir('GET', '/cuentas')).datos[0].id;
  const categoria_id = (await ana.pedir('GET', '/categorias')).datos[0].id;
  const l = [await nuevo(), await nuevo(), await nuevo({ tipo: 'ingreso' })];
  const otro = await nuevo({ comercio: 'Aparte del lote' });
  expect(new Set((await ana.pedir('GET', '/movimientos/ids?mes=2025-03&buscar=Lote&tipo=gasto')).datos)).toEqual(new Set([l[0], l[1], otro]));
  const ver = async (id: number) => (await ana.pedir('GET', `/movimientos/${id}`)).datos.movimiento;
  expect((await ana.pedir('POST', '/movimientos/clasificar', { ids: l, categoria_id })).estado).toBe(200);
  expect((await ana.pedir('POST', '/movimientos/cuenta', { ids: l, cuenta_id: cuenta })).datos.cambiados).toBe(3);
  expect(await ver(l[1]!)).toMatchObject({ categoria_id, cuenta_id: cuenta });
  expect((await ver(otro)).cuenta_id).toBeNull();
  for (const [ruta, d] of [['borrar', {}], ['clasificar', { categoria_id }], ['cuenta', { cuenta_id: cuenta }]] as const) expect([404, 422], ruta).toContain((await eva2.pedir('POST', `/movimientos/${ruta}`, { ids: l, ...d })).estado);
  expect((await ana.pedir('POST', '/movimientos/borrar', { ids: [l[0], 999_999] })).estado).toBe(404); // o todos o ninguno
  expect((await ver(l[0]!)).id).toBe(l[0]);
  expect((await ana.pedir('POST', '/movimientos/borrar', { ids: l })).datos.borrados).toBe(3);
  expect((await ana.pedir('GET', '/movimientos/ids?mes=2025-03&buscar=Lote')).datos).toEqual([otro]);
  await ana.pedir('DELETE', `/movimientos/${otro}`);
});

it('listas: junta lo repetido, recuerda precios y compara lugares', async () => {
  const nueva = async (lugar: string) => (await ana.pedir('POST', '/listas', { nombre: 'Comparar', lugar })).datos.id;
  for (const [lugar, precio] of [['Caro', 200_00], ['Barato', 150_00]] as const) {
    const id = await nueva(lugar);
    await ana.pedir('POST', `/listas/${id}/articulos`, { nombre: 'Avena', cantidad: 1, unidad: 'kg', precio, en_canasto: true });
    expect((await ana.pedir('POST', `/listas/${id}/pagar`, { monto: precio, comercio: lugar, fecha: hoy(), en_presupuesto: false })).estado).toBe(200);
  }
  const id = await nueva('Caro');
  const varios = (articulos: Json[]) => ana.pedir('POST', `/listas/${id}/varios`, { articulos });
  expect((await varios([{ nombre: 'avena', cantidad: 2, unidad: 'kg' }, { nombre: 'Jabón de lavar' }, { nombre: 'AVENA', cantidad: 1, unidad: 'kg' }])).datos).toEqual({ agregados: 2, sumados: 1 });
  expect((await varios([{ nombre: 'Avena', cantidad: 1, unidad: 'kg' }])).datos).toEqual({ agregados: 0, sumados: 1 });
  const d = (await ana.pedir('GET', `/listas/${id}`)).datos;
  expect(d.articulos.map((a: Json) => [a.nombre, a.cantidad, a.unidad, a.precio, a.seccion])).toEqual([['avena', 4, 'kg', 150_00, 'Abarrotes'], ['Jabón de lavar', 1, '', 0, 'Limpieza']]);
  expect(d.precios.filter((p: Json) => p.nombre === 'Avena').map((p: Json) => [p.lugar, p.precio]).sort()).toEqual([['Barato', 150_00], ['Caro', 200_00]]);
  expect(d.frecuentes).toContainEqual(expect.objectContaining({ nombre: 'Avena', veces: 2 }));
  expect((await eva2.pedir('POST', `/listas/${id}/varios`, { articulos: [{ nombre: 'x' }] })).estado).toBe(404);
  const a = d.articulos[1];
  expect((await ana.pedir('PUT', `/listas/${id}/articulos/${a.id}`, { nombre: a.nombre, cantidad: 1, precio: 0, seccion: 'Otros', nota: 'El azul' })).estado).toBe(200);
  const copia = (await ana.pedir('POST', `/listas/${id}/copiar`)).datos.id;
  expect((await ana.pedir('GET', `/listas/${copia}`)).datos.articulos[1]).toMatchObject({ seccion: 'Otros', nota: 'El azul' });
  for (const l of (await ana.pedir('GET', '/listas')).datos.filter((x: Json) => x.nombre.startsWith('Comparar'))) { if (l.cerrada) await ana.pedir('POST', `/listas/${l.id}/abrir`); await ana.pedir('DELETE', `/listas/${l.id}`); }
});

it('estado de cuenta: propone, avisa lo parecido y no repite al subirlo otra vez', async () => {
  const cuenta_id = (await ana.pedir('POST', '/cuentas', { nombre: 'Banco de prueba', tipo: 'cuenta', activo: true })).datos.id;
  const comida = (await ana.pedir('GET', '/categorias')).datos[0].id;
  const fila = (fecha: string, monto: number, comercio: string, tipo = 'gasto', categoria_id: number | null = null) => ({ fecha, monto, comercio, tipo, categoria_id });
  const anotado = (await ana.pedir('POST', '/movimientos', { tipo: 'gasto', fecha: '2025-03-04', monto: 4321_00, comercio: 'Lo anoté yo' })).datos.id;
  const filas = [fila('2025-03-05', 4321_00, 'COMERCIO X'), fila('2025-03-06', 900_00, 'BUS'), fila('2025-03-06', 900_00, 'BUS'), fila('2025-03-15', 5000_00, 'SALARIO', 'ingreso'), fila('2025-03-20', 777_00, 'PANADERIA', 'gasto', comida)];
  const revisar = async () => (await ana.pedir('POST', '/extracto/revisar', { cuenta_id, filas })).datos.map((x: Json) => x.estado);
  expect(await revisar()).toEqual(['parecido', 'nuevo', 'nuevo', 'nuevo', 'nuevo']);
  // Se deja fuera la primera de las dos iguales: solo la segunda queda como subida.
  expect((await ana.pedir('POST', '/extracto', { cuenta_id, filas, escogidas: [2, 3, 4] })).datos).toEqual({ guardados: 3, repetidos: 0, cerrados: 0 });
  expect(await revisar()).toEqual(['parecido', 'nuevo', 'subido', 'subido', 'subido']);
  expect((await ana.pedir('POST', '/extracto', { cuenta_id, filas, escogidas: [1, 2, 3, 4] })).datos).toEqual({ guardados: 1, repetidos: 3, cerrados: 0 });
  const suyos = (await ana.pedir('GET', `/movimientos?cuenta=${cuenta_id}`)).datos.filas;
  expect(suyos.map((m: Json) => [m.monto, m.mes, m.origen, m.en_presupuesto]).sort()).toEqual([[5000_00, '2025-03', 'importado', 0], [777_00, '2025-03', 'importado', 0], [900_00, '2025-03', 'importado', 0], [900_00, '2025-03', 'importado', 0]].sort());
  // Aprende la categoría para la próxima.
  expect((await ana.pedir('POST', '/extracto/revisar', { cuenta_id, filas: [fila('2025-04-20', 1_00, 'PANADERIA')] })).datos[0]).toEqual({ estado: 'nuevo', con: null, categoria_id: comida });
  expect((await eva2.pedir('POST', '/extracto', { cuenta_id, filas, escogidas: [0] })).estado).toBe(404);
  expect((await eva2.pedir('POST', '/extracto/revisar', { cuenta_id, filas })).estado).toBe(404);
  expect((await ana.pedir('POST', '/extracto', { cuenta_id, filas, escogidas: [9] })).estado).toBe(422);
  for (const m of suyos) await ana.pedir('DELETE', `/movimientos/${m.id}`);
  await ana.pedir('DELETE', `/movimientos/${anotado}`);
  expect((await ana.pedir('DELETE', `/cuentas/${cuenta_id}`)).estado).toBe(200);
});

it('pagos que vienen: tres meses con lo que va quedando', async () => {
  const d = (await ana.pedir('GET', '/proximos')).datos;
  const m = (await ana.pedir('GET', `/meses/${mes}`)).datos;
  expect(d.meses).toHaveLength(3);
  expect(d.en_mano).toBe(m.resumen.en_mano);
  expect(d.pagos.filter((p: Json) => p.partida_id && p.fecha.startsWith(mes))).toHaveLength(m.resumen.pendientes.length);
  let saldo = d.en_mano;
  for (const p of d.pagos) { saldo += p.monto ?? 0; expect(p.saldo).toBe(saldo); }
  expect(d.pagos.some((p: Json) => p.previsto)).toBe(true);
  const otro = (await eva2.pedir('GET', '/proximos')).datos;
  expect(otro.pagos.every((p: Json) => !d.pagos.some((x: Json) => x.ruta && x.ruta === p.ruta))).toBe(true);
});

it('listas de compras: se arman, se pagan contra el presupuesto y se reabren', async () => {
  const partidaDe = async () => (await ana.pedir('GET', `/meses/${mes}`)).datos.partidas.find((p: Json) => p.sobre);
  const antes = await partidaDe();
  const id = (await ana.pedir('POST', '/listas', { nombre: 'Súper', partida_id: antes.id })).datos.id;
  const agregar = async (d: Json) => (await ana.pedir('POST', `/listas/${id}/articulos`, d)).datos.id;
  const arroz = await agregar({ nombre: 'Arroz', cantidad: 2, precio: 150000 });
  await agregar({ nombre: 'Tomate', cantidad: 1.5, precio: 100001 });
  await agregar({ nombre: 'Jabón', cantidad: 1, precio: 0 });
  expect((await ana.pedir('PUT', `/listas/${id}/articulos/${arroz}`, { nombre: 'Arroz', cantidad: 2, precio: 150000, en_canasto: true })).estado).toBe(200);
  const d = (await ana.pedir('GET', `/listas/${id}`)).datos;
  expect(d.lista).toMatchObject({ articulos: 3, echados: 1, canasto: 300000, estimado: 450002 });
  expect(d.partida.real).toBe(antes.real);
  // Nadie más la ve ni la toca.
  expect((await eva2.pedir('GET', `/listas/${id}`)).estado).toBe(404);
  expect((await eva2.pedir('PUT', `/listas/${id}/articulos/${arroz}`, { nombre: 'x' })).estado).toBe(404);
  expect((await eva2.pedir('POST', '/listas', { nombre: 'x', partida_id: antes.id })).estado).toBe(422);
  const pago = await ana.pedir('POST', `/listas/${id}/pagar`, { monto: 300000, fecha: hoy(), partida_id: antes.id, pasar_pendientes: true });
  expect(pago.estado).toBe(200);
  expect((await partidaDe()).real).toBe(antes.real + 300000);
  expect((await ana.pedir('GET', `/listas/${pago.datos.pendientes}`)).datos.articulos.map((a: Json) => a.nombre)).toEqual(['Tomate', 'Jabón']);
  expect((await ana.pedir('POST', `/listas/${id}/articulos`, { nombre: 'Tarde' })).estado).toBe(409);
  expect((await ana.pedir('POST', `/listas/${id}/abrir`)).estado).toBe(200);
  expect((await partidaDe()).real).toBe(antes.real);
  // Con una compra que ya llegó, no se duplica.
  const m = (await ana.pedir('POST', '/movimientos', { tipo: 'gasto', fecha: hoy(), monto: 77700, en_presupuesto: true })).datos.id;
  expect((await ana.pedir('POST', `/listas/${id}/pagar`, { movimiento_id: m, fecha: hoy(), partida_id: antes.id })).estado).toBe(200);
  expect((await partidaDe()).real).toBe(antes.real + 77700);
  expect((await ana.pedir('DELETE', `/movimientos/${m}`)).estado).toBe(200);
  expect((await ana.pedir('GET', `/listas/${id}`)).datos.lista.movimiento_id).toBeNull();
  expect((await ana.pedir('DELETE', `/listas/${id}`)).estado).toBe(200);
});

it('un gasto fijo pasa al día a día sin perder lo pagado y cada compra rebaja lo que queda', async () => {
  const [a, b] = [40, 41].map((n) => sumarMeses(hoy().slice(0, 7), n)) as [string, string];
  const id = (await ana.pedir('POST', '/gastos-fijos', { nombre: 'Gasolina', categoria_id: null, sobre: false, monto: 2500000, quincena: 1, dia: 5, monto2: 2500000, dia2: 20, activo: true })).datos.id;
  for (const m of [a, b]) await ana.pedir('POST', '/meses', { mes: m });
  const lineas = async (m: string) => (await ana.pedir('GET', `/meses/${m}`)).datos.partidas.filter((p: Json) => p.nombre === 'Gasolina');
  const [una, dos] = await lineas(a);
  await ana.pedir('POST', `/partidas/${una.id}/registro`, { fecha: `${a}-05`, monto: 1000000, cuenta_id: null, completo: true });
  await ana.pedir('POST', `/partidas/${dos.id}/registro`, { fecha: `${a}-20`, monto: 500000, cuenta_id: null, completo: true });
  // Nadie más lo puede cambiar.
  expect((await eva2.pedir('PUT', `/partidas/${una.id}/dia-a-dia`)).estado).toBe(404);
  expect((await ana.pedir('PUT', `/partidas/${una.id}/dia-a-dia`)).estado).toBe(200);
  expect(await lineas(a)).toMatchObject([{ id: una.id, sobre: true, hecho: false, planeado: 5000000, real: 1500000, registros: 2 }]);
  // El gasto fijo y el mes siguiente quedan iguales.
  expect(await lineas(b)).toMatchObject([{ sobre: true, planeado: 5000000, real: 0 }]);
  expect((await ana.pedir('GET', '/gastos-fijos')).datos.find((g: Json) => g.id === id)).toMatchObject({ sobre: 1, monto: 5000000, monto2: 0 });
  // Cada vez que echa gasolina se suma en su línea, aunque no tenga categoría.
  for (const [dia, monto] of [['10', 1200000], ['24', 2600000]] as const) expect((await ana.pedir('POST', '/movimientos', { tipo: 'gasto', fecha: `${a}-${dia}`, monto, comercio: 'Gasolina', presupuesto: a, en_presupuesto: true, partida_id: una.id })).estado).toBe(201);
  expect(await lineas(a)).toMatchObject([{ real: 5300000, registros: 4 }]);
  const mesA = (await ana.pedir('GET', `/meses/${a}`)).datos;
  expect(mesA.resumen.pendientes.some((p: Json) => p.partida_id === una.id)).toBe(false);
  const extra = (await ana.pedir('POST', `/meses/${a}/partidas`, { tipo: 'gasto', nombre: 'Regalo', sobre: false, extra: true, planeado: 5000, quincena: 1, dia: 3, categoria_id: null })).datos.id;
  expect((await ana.pedir('PUT', `/partidas/${extra}/dia-a-dia`)).estado).toBe(422);
  await ana.pedir('DELETE', `/gastos-fijos/${id}`);
  for (const x of mesA.movimientos) await ana.pedir('DELETE', `/movimientos/${x.id}`);
  for (const m of [a, b]) await ana.pedir('DELETE', `/meses/${m}`);
});

it('un gasto fijo se divide en las dos quincenas y el cambio llega a los presupuestos abiertos sin pagos', async () => {
  const [a, b, c] = [0, 1, 2].map((n) => sumarMeses(hoy().slice(0, 7), 30 + n)) as [string, string, string];
  const cuerpo = { nombre: 'Verdura', categoria_id: null, sobre: false, monto: 3000000, quincena: 1, dia: 5, activo: true };
  const id = (await ana.pedir('POST', '/gastos-fijos', cuerpo)).datos.id;
  for (const m of [a, b, c]) await ana.pedir('POST', '/meses', { mes: m });
  const ver = async (m: string) => (await ana.pedir('GET', `/meses/${m}`)).datos.partidas.filter((p: Json) => p.nombre === 'Verdura').map((p: Json) => [p.planeado, p.quincena, p.dia]);
  const linea = async (m: string) => (await ana.pedir('GET', `/meses/${m}`)).datos.partidas.find((p: Json) => p.nombre === 'Verdura');
  // En uno ya pagó y en otro cambió el monto a mano: esos dos no se tocan.
  await ana.pedir('POST', `/partidas/${(await linea(a)).id}/registro`, { fecha: `${a}-05`, monto: 3000000, cuenta_id: null, completo: true });
  await ana.pedir('PUT', `/partidas/${(await linea(b)).id}`, { nombre: 'Verdura', categoria_id: null, sobre: false, planeado: 2500000, quincena: 1, dia: 5 });
  const dividido = { ...cuerpo, monto: 1500000, monto2: 1500000, dia2: 20 };
  expect((await ana.pedir('PUT', `/gastos-fijos/${id}?aplicar=1`, dividido)).datos.meses).toBe(1);
  expect(await ver(a)).toEqual([[3000000, 1, 5]]);
  expect(await ver(b)).toEqual([[2500000, 1, 5]]);
  expect(await ver(c)).toEqual([[1500000, 1, 5], [1500000, 2, 20]]);
  // Sin pedirlo, los presupuestos no cambian; y volver a un solo pago deja una sola línea.
  expect((await ana.pedir('PUT', `/gastos-fijos/${id}`, dividido)).datos.meses).toBe(0);
  await ana.pedir('PUT', `/gastos-fijos/${id}?aplicar=1`, { ...cuerpo, quincena: 2, dia: 20 });
  expect(await ver(c)).toEqual([[3000000, 2, 20]]);
  expect((await ana.pedir('PUT', `/gastos-fijos/${id}`, { ...dividido, quincena: 2 })).estado).toBe(422);
  // Una línea del mes también se puede dividir.
  expect((await ana.pedir('PUT', `/partidas/${(await linea(c)).id}`, { nombre: 'Verdura', categoria_id: null, sobre: false, planeado: 1000000, quincena: 1, dia: 15, segunda: { planeado: 2000000, dia: 30 } })).estado).toBe(200);
  expect(await ver(c)).toEqual([[1000000, 1, 15], [2000000, 2, 30]]);
  // Al borrarlo se puede quitar también de los presupuestos, menos donde ya pagó.
  expect((await ana.pedir('DELETE', `/gastos-fijos/${id}?aplicar=1`)).datos.meses).toBe(2);
  expect([await ver(a), await ver(b), await ver(c)]).toEqual([[[3000000, 1, 5]], [], []]);
  for (const x of (await ana.pedir('GET', `/meses/${a}`)).datos.movimientos) await ana.pedir('DELETE', `/movimientos/${x.id}`);
  for (const m of [a, b, c]) await ana.pedir('DELETE', `/meses/${m}`);
});

it('un gasto fijo cada varios meses entra solo en los meses que le toca', async () => {
  const [a, b, c, d] = [0, 1, 2, 3].map((n) => sumarMeses(hoy().slice(0, 7), 40 + n)) as [string, string, string, string];
  const cuerpo = { nombre: 'Póliza', categoria_id: null, sobre: false, monto: 9000000, quincena: 1, dia: 5, activo: true };
  expect((await ana.pedir('POST', '/gastos-fijos', { ...cuerpo, cada_meses: 3 })).estado).toBe(422); // falta un mes en que toca
  expect((await ana.pedir('POST', '/gastos-fijos', { ...cuerpo, cada_meses: 5, desde: a })).estado).toBe(422);
  const id = (await ana.pedir('POST', '/gastos-fijos', { ...cuerpo, cada_meses: 3, desde: a })).datos.id;
  await ana.pedir('POST', '/meses', { mes: a });
  for (const m of [b, c, d]) await ana.pedir('POST', '/meses', { mes: m, copiar_de: a }); // al copiar tampoco se cuela
  const ver = async (m: string) => (await ana.pedir('GET', `/meses/${m}`)).datos.partidas.filter((p: Json) => p.nombre === 'Póliza').length;
  const todos = async () => [await ver(a), await ver(b), await ver(c), await ver(d)];
  expect(await todos()).toEqual([1, 0, 0, 1]);
  // Al cambiar cada cuánto se paga, los presupuestos abiertos se ajustan: sale de unos y entra en otros.
  expect((await ana.pedir('PUT', `/gastos-fijos/${id}?aplicar=1`, { ...cuerpo, cada_meses: 2, desde: a })).datos.meses).toBe(3);
  expect(await todos()).toEqual([1, 0, 1, 0]);
  await ana.pedir('PUT', `/gastos-fijos/${id}?aplicar=1`, { ...cuerpo, cada_meses: 12, desde: b });
  expect(await todos()).toEqual([0, 1, 0, 0]);
  await ana.pedir('PUT', `/gastos-fijos/${id}?aplicar=1`, cuerpo);
  expect(await todos()).toEqual([1, 1, 1, 1]);
  expect((await ana.pedir('GET', '/gastos-fijos')).datos.find((g: Json) => g.id === id)).toMatchObject({ cada_meses: 1, desde: '' });
  // Desde el presupuesto también se puede dejar repetido cada varios meses.
  await ana.pedir('POST', `/meses/${a}/partidas`, { tipo: 'gasto', nombre: 'Fumigar', categoria_id: null, sobre: false, planeado: 5000, quincena: 1, dia: 3, repetir: true, cada_meses: 6 });
  const fumigar = (await ana.pedir('GET', '/gastos-fijos')).datos.find((g: Json) => g.nombre === 'Fumigar');
  expect(fumigar).toMatchObject({ cada_meses: 6, desde: a });
  for (const x of [id, fumigar.id]) await ana.pedir('DELETE', `/gastos-fijos/${x}`);
  for (const m of [a, b, c, d]) await ana.pedir('DELETE', `/meses/${m}`);
});

it('el presupuesto se divide según cómo le pagan a cada persona', async () => {
  const poner = (forma: string, fecha = '') => ana.pedir('PUT', '/perfil/pago', { forma, fecha });
  expect((await ana.pedir('GET', '/perfil')).datos.pago).toEqual({ forma: 'quincenal', fecha: '' });
  expect((await poner('semanal')).estado).toBe(422);
  expect((await poner('diario')).estado).toBe(422);
  // Mayo de 2035 tiene cinco martes: 1, 8, 15, 22 y 29. Junio tiene cuatro.
  const [mes, otro] = ['2035-05', '2035-06'];
  await poner('semanal', '2035-05-08');
  const id = (await ana.pedir('POST', '/ingresos', { nombre: 'Planilla semanal', fuente: '', monto: 5000000, quincena: 1, dia: 15, cada_pago: true, desde: mes, activo: true })).datos.id;
  const ahorro = (await ana.pedir('POST', '/ahorros', { nombre: 'Cada dos semanas', meta: 0, cuota: 100000, frecuencia: 'bisemanal', dia1: 1, dia2: 28, inicio: '2035-05-08', fin: '2035-06-30', activo: true })).datos.id;
  expect((await ana.pedir('GET', '/ahorros')).datos.find((x: Json) => x.id === ahorro)).toMatchObject({ frecuencia: 'bisemanal', cuotas: [{ fecha: '2035-05-08' }, { fecha: '2035-05-22' }, { fecha: '2035-06-05' }, { fecha: '2035-06-19' }] });
  await ana.pedir('POST', '/meses', { mes });
  await ana.pedir('POST', '/meses', { mes: otro, copiar_de: mes });
  const ver = async (m: string) => (await ana.pedir('GET', `/meses/${m}`)).datos;
  const lineas = (d: Json, nombre: string) => d.partidas.filter((p: Json) => p.nombre === nombre).map((p: Json) => [p.dia, p.periodo]);
  const d = await ver(mes);
  expect(d.forma).toBe('semanal');
  expect(lineas(d, 'Planilla semanal')).toEqual([[1, 1], [8, 2], [15, 3], [22, 4], [29, 5]]);
  expect(lineas(d, 'Cada dos semanas')).toEqual([[8, 2], [22, 4]]);
  expect(d.resumen.periodos).toHaveLength(5);
  expect(d.resumen.periodos.reduce((t: number, p: Json) => t + p.queda, 0) + d.resumen.inicial).toBe(d.resumen.al_cierre);
  expect(d.resumen.periodos.reduce((t: number, p: Json) => t + p.plan.gastos, 0)).toBe(d.resumen.plan.gastos);
  // Al copiar otro mes, lo semanal sigue los días de pago del mes nuevo.
  expect(lineas(await ver(otro), 'Planilla semanal')).toEqual([[5, 1], [12, 2], [19, 3], [26, 4]]);
  // Un pago atrasado cuenta en la semana de su línea, no en la del día en que se pagó.
  const primera = d.partidas.find((p: Json) => p.nombre === 'Planilla semanal' && p.dia === 1);
  await ana.pedir('POST', `/partidas/${primera.id}/registro`, { fecha: '2035-05-10', monto: 5000000, cuenta_id: null, completo: true });
  expect((await ver(mes)).resumen.periodos.map((p: Json) => p.real.ingresos)).toEqual([5000000, 0, 0, 0, 0]);
  // El depósito de una cuota queda en la línea de su semana.
  await ana.pedir('POST', `/ahorros/${ahorro}/movimientos`, { fecha: '2035-05-22', monto: 100000, fecha_cuota: '2035-05-22' });
  expect((await ver(mes)).partidas.filter((p: Json) => p.nombre === 'Cada dos semanas').map((p: Json) => p.real)).toEqual([0, 100000]);
  // Al cambiar la forma de pago las líneas no cambian, solo cómo se agrupan; y traer del catálogo no las repite.
  await poner('quincenal');
  expect((await ana.pedir('POST', `/meses/${mes}/catalogo`, {})).datos.cantidad).toBe(0);
  expect(lineas(await ver(mes), 'Planilla semanal')).toEqual([[1, 1], [8, 1], [15, 1], [22, 2], [29, 2]]);
  await poner('mensual');
  expect((await ver(mes)).resumen.periodos).toHaveLength(1);
  await poner('quincenal');
  for (const x of (await ver(mes)).movimientos) await ana.pedir('DELETE', x.tipo === 'ahorro' ? `/ahorros/movimientos/${x.id}` : `/movimientos/${x.id}`);
  for (const m of [mes, otro]) await ana.pedir('DELETE', `/meses/${m}`);
  await ana.pedir('DELETE', `/ahorros/${ahorro}`);
  await ana.pedir('DELETE', `/ingresos/${id}`);
});

it('la línea y su pago se editan juntos', async () => {
    const mes = '2033-03';
    await ana.pedir('POST', '/meses', { mes, vacio: true });
    const linea = { nombre: 'Internet', categoria_id: null, sobre: false, planeado: 20_000_00, quincena: 1, dia: 5 };
    const { id } = (await ana.pedir('POST', `/meses/${mes}/partidas`, { tipo: 'gasto', ...linea })).datos;
    const cambiar = (d: object) => ana.pedir('PUT', `/partidas/${id}`, { ...linea, ...d });
    const ver = async () => { const { datos } = await ana.pedir('GET', `/meses/${mes}`); return { p: datos.partidas[0], movs: datos.movimientos }; };
    expect((await cambiar({ pago: { monto: 19_500_00, fecha: '2033-03-05', cuenta_id: null } })).estado).toBe(200);
    expect((await ver()).p).toMatchObject({ real: 19_500_00, hecho: true });
    // Sin `pago` no se toca lo registrado; con él se cambia el mismo pago, no se agrega otro.
    await cambiar({ nombre: 'Internet y cable', planeado: 21_000_00 });
    await cambiar({ nombre: 'Internet y cable', pago: { monto: 21_000_00, fecha: '2033-03-06', cuenta_id: null } });
    const uno = await ver();
    expect(uno.p).toMatchObject({ nombre: 'Internet y cable', planeado: 20_000_00, real: 21_000_00 });
    expect(uno.movs).toHaveLength(1);
    expect(uno.movs[0]).toMatchObject({ nombre: 'Internet y cable', fecha: '2033-03-06', monto: 21_000_00 });
    // Con dos pagos ya no se sabe cuál cambiar.
    await ana.pedir('POST', `/partidas/${id}/registro`, { fecha: '2033-03-07', monto: 1_000_00, cuenta_id: null, completo: true });
    expect((await cambiar({ pago: { monto: 5_00, fecha: '2033-03-06', cuenta_id: null } })).estado).toBe(409);
    expect((await cambiar({ pago: null })).estado).toBe(200);
    expect(await ver()).toMatchObject({ p: { real: 0, hecho: false }, movs: [] });
    await ana.pedir('DELETE', `/meses/${mes}`);
  });
  it('límite de una de crédito, débito que se liga después y movimientos sin cuenta', async () => {
    const crear = async (d: Json) => (await ana.pedir('POST', '/cuentas', { activo: true, ...d })).datos.id as number;
    const una = async (x: number) => (await ana.pedir('GET', '/cuentas')).datos.find((c: Json) => c.id === x);
    const mover = async (d: Json) => (await ana.pedir('POST', '/movimientos', { tipo: 'gasto', fecha: hoy(), en_presupuesto: false, ...d })).datos.id as number;
    const banco = await crear({ nombre: 'Cuenta Prueba', tipo: 'cuenta', ultimos4: '7788', saldo: 1000_00 });
    const debito = await crear({ nombre: 'Débito suelta', tipo: 'debito', ultimos4: '7799' });
    const credito = await crear({ nombre: 'Crédito Prueba', tipo: 'credito' });
    expect((await una(banco)).ultimos4).toBe('7788');

    const datos = { limite: 5000_00, dia_corte: 18, dia_pago: 3 };
    expect((await ana.pedir('PUT', `/cuentas/${credito}/saldo`, { saldo: -300_00, credito: datos })).estado).toBe(200);
    expect((await ana.pedir('PUT', `/cuentas/${banco}/saldo`, { saldo: 1000_00, credito: datos })).estado).toBe(422);
    const ids = [await mover({ monto: 200_00, cuenta_id: credito }), await mover({ monto: 100_00, cuenta_id: debito })];
    expect(await una(credito)).toMatchObject({ ...datos, saldo: -500_00 });

    // Al ligarla, lo que ya se pagó con ella también se rebaja de la cuenta.
    expect((await una(banco)).saldo).toBe(1000_00);
    expect((await ana.pedir('PUT', `/cuentas/${debito}`, { nombre: 'Débito suelta', tipo: 'debito', ultimos4: '7799', banco_id: banco, activo: true })).estado).toBe(200);
    expect((await una(banco)).saldo).toBe(900_00);

    ids.push(await mover({ monto: 50_00, comercio: 'Sin forma de pago' }));
    const sin = (await ana.pedir('GET', '/movimientos?cuenta=sin')).datos.filas as Json[];
    expect(sin.some((m) => m.id === ids[2])).toBe(true);
    expect(sin.every((m) => !m.cuenta_id && !m.cuenta_destino_id)).toBe(true);
    await ana.pedir('POST', '/movimientos/borrar', { ids });
    for (const x of [debito, credito, banco]) expect((await ana.pedir('DELETE', `/cuentas/${x}`)).estado).toBe(200);
  });
  it('si llega menos de lo previsto, se marca completo y manda lo real', async () => {
    const mes = '2033-05';
    await ana.pedir('POST', '/meses', { mes, vacio: true });
    const { id } = (await ana.pedir('POST', `/meses/${mes}/partidas`, { tipo: 'ingreso', nombre: 'Pago de prueba', sobre: false, planeado: 500000, quincena: 1, dia: 15, categoria_id: null })).datos;
    const completo = (x: boolean) => ana.pedir('PUT', `/partidas/${id}/completo`, { completo: x });
    const resumen = async () => (await ana.pedir('GET', `/meses/${mes}`)).datos.resumen;
    expect((await completo(true)).estado).toBe(422); // sin nada recibido no hay un valor real
    const mov = { tipo: 'ingreso', fecha: `${mes}-15`, monto: 480000, moneda: 'CRC', cuenta_id: null, cuenta_destino_id: null, comercio: 'Depósito', presupuesto: mes, en_presupuesto: true, partida_id: id, categoria_id: null };
    const m = (await ana.pedir('POST', '/movimientos', mov)).datos.id;
    expect(await resumen()).toMatchObject({ en_mano: 480000, por_recibir: 20000, al_cierre: 500000 });
    expect((await completo(true)).estado).toBe(200);
    expect(await resumen()).toMatchObject({ en_mano: 480000, por_recibir: 0, al_cierre: 480000 });
    // Al sacar el movimiento de la línea, vuelve a esperarse.
    expect((await ana.pedir('PUT', `/movimientos/${m}`, { ...mov, partida_id: null, presupuesto: null, en_presupuesto: false })).estado).toBe(200);
    expect(await resumen()).toMatchObject({ en_mano: 0, por_recibir: 500000 });
    await ana.pedir('DELETE', `/movimientos/${m}`);
    await ana.pedir('DELETE', `/meses/${mes}`);
  });
  it('un extra es solo de su mes y uno fijo entra en los presupuestos que siguen', async () => {
    const [mes, otro, copia] = ['2033-01', '2033-02', '2033-03'];
    for (const m of [mes, otro]) await ana.pedir('POST', '/meses', { mes: m, vacio: true });
    const agregar = (x: Json) => ana.pedir('POST', `/meses/${mes}/partidas`, { tipo: 'gasto', sobre: false, planeado: 300000, quincena: 1, dia: 10, categoria_id: null, ...x });
    const lineas = async (m: string) => (await ana.pedir('GET', `/meses/${m}`)).datos.partidas as Json[];
    const llamada = async (m: string, nombre: string) => (await lineas(m)).filter((p) => p.nombre === nombre);

    expect((await agregar({ nombre: 'Regalo', extra: true })).estado).toBe(201);
    expect((await agregar({ nombre: 'Regalo', extra: true, repetir: true })).estado).toBe(422);
    expect(await llamada(mes, 'Regalo')).toMatchObject([{ extra: true, ref_id: null }]);
    expect(await llamada(otro, 'Regalo')).toHaveLength(0);

    // Lo ya pagado queda como movimiento de ese mes, sin línea.
    expect((await ana.pedir('POST', '/movimientos', { tipo: 'gasto', fecha: `${mes}-05`, monto: 150000, moneda: 'CRC', cuenta_id: null, cuenta_destino_id: null, comercio: 'Llanta', presupuesto: mes, en_presupuesto: true, partida_id: null, categoria_id: null })).estado).toBe(201);
    const { datos } = await ana.pedir('GET', `/meses/${mes}`);
    expect(datos.movimientos.find((m: Json) => m.nombre === 'Llanta')).toMatchObject({ partida_id: null, monto: 150000 });

    expect((await agregar({ nombre: 'Gimnasio nuevo', repetir: true })).estado).toBe(201);
    expect((await agregar({ nombre: 'Marchamo nuevo', repetir: true, cada_meses: 12 })).estado).toBe(201);
    expect(await llamada(otro, 'Gimnasio nuevo')).toMatchObject([{ extra: false, planeado: 300000 }]);
    expect(await llamada(otro, 'Marchamo nuevo')).toHaveLength(0);

    await ana.pedir('POST', '/meses', { mes: copia, copiar_de: mes });
    expect(await llamada(copia, 'Regalo')).toHaveLength(0);
    expect(await llamada(copia, 'Gimnasio nuevo')).toHaveLength(1);
    for (const g of (await ana.pedir('GET', '/gastos-fijos')).datos.filter((x: Json) => / nuevo$/.test(x.nombre))) await ana.pedir('DELETE', `/gastos-fijos/${g.id}`);
    for (const m of [mes, otro, copia]) await ana.pedir('DELETE', `/meses/${m}`);
  });
  it('quien administra ve los accesos y la bitácora', async () => {
    const x = new Persona();
    await x.pedir('POST', '/acceso/entrar', { correo: 'fantasma@prueba.test', clave: 'mala' });
    const { datos } = await jefa.pedir('GET', '/admin/accesos');
    expect(datos[0]).toMatchObject({ correo: 'fantasma@prueba.test', nombre: null, resultado: 'clave' });
    expect(datos.some((a: Json) => a.correo === 'ana@prueba.test' && a.resultado === 'entro')).toBe(true);
    expect(JSON.stringify(datos)).not.toContain('mala');
    expect((await jefa.pedir('GET', '/admin/bitacora')).datos.length).toBeGreaterThan(0);
    for (const r of ['/admin/accesos', '/admin/bitacora']) expect((await ana.pedir('GET', r)).estado).toBe(403);
  });
  it('la sesión vence por inactividad y solo usarla la alarga', async () => {
    const { cliente } = await import('../server/db.ts');
    const [{ vence }] = (await cliente.execute('SELECT vence FROM sesiones ORDER BY vence DESC LIMIT 1')).rows as unknown as [{ vence: number }];
    expect(vence - Date.now()).toBeLessThanOrEqual(15 * 60_000);
    const { user_id } = (await cliente.execute({ sql: 'SELECT id user_id FROM usuarios WHERE correo = ?', args: ['ana@prueba.test'] })).rows[0] as unknown as { user_id: number };
    const poner = (en: number) => cliente.execute({ sql: 'UPDATE sesiones SET vence = ? WHERE user_id = ?', args: [Date.now() + en, user_id] });
    const queda = async () => Number((await cliente.execute({ sql: 'SELECT MAX(vence) v FROM sesiones WHERE user_id = ?', args: [user_id] })).rows[0]!.v) - Date.now();
    await poner(60_000);
    await ana.pedir('GET', '/pendientes');
    expect(await queda()).toBeLessThan(61_000);
    expect((await ana.pedir('POST', '/acceso/seguir')).estado).toBe(200);
    expect(await queda()).toBeGreaterThan(14 * 60_000);
    await poner(30 * 86_400_000); // una sesión de las de antes
    expect((await ana.pedir('GET', '/pendientes')).estado).toBe(401);
    await poner(-1);
    expect((await ana.pedir('POST', '/acceso/seguir')).estado).toBe(401);
    await poner(15 * 60_000);
    expect((await ana.pedir('GET', '/pendientes')).estado).toBe(200);
  });
  it('al rehacer un presupuesto, lo ya pagado vuelve a su línea', async () => {
  const m = '2031-08';
  const ver = async () => (await ana.pedir('GET', `/meses/${m}`)).datos;
  const gasto = async (nombre: string, quincena: number, dia: number) => (await ana.pedir('POST', '/gastos-fijos', { nombre, categoria_id: null, sobre: false, monto: 3000000, quincena, dia, activo: true })).datos.id as number;
  const fijos = [await gasto('Carne', 1, 5), await gasto('Carne', 2, 20), await gasto('Teléfono', 1, 8)];
  const deuda = (await ana.pedir('POST', '/deudas', { nombre: 'Cocina', acreedor: '', saldo: 60000000, tasa: 0, cuota: 6000000, dia: 10, inicio: '2031-01-01', en_presupuesto: true, activo: true })).datos.id;
  const ahorro = (await ana.pedir('POST', '/ahorros', { nombre: 'Paseo', meta: 12000000, cuota: 1000000, frecuencia: 'quincenal', dia1: 15, dia2: 28, inicio: `${m}-01`, fin: '2031-12-28', activo: true })).datos.id;
  await ana.pedir('POST', '/meses', { mes: m });
  const linea = (d: Json, nombre: string, q = 1) => d.partidas.find((p: Json) => p.nombre === nombre && p.quincena === q);
  let d = await ver();
  const pagar = (p: Json, fecha: string) => ana.pedir('POST', `/partidas/${p.id}/registro`, { fecha, monto: p.planeado, cuenta_id: null, completo: true });
  await pagar(linea(d, 'Carne', 2), `${m}-21`);
  await pagar(linea(d, 'Cocina'), `${m}-10`);
  await pagar(linea(d, 'Paseo', 2), `${m}-28`);
  await ana.pedir('POST', '/movimientos', { tipo: 'gasto', fecha: `${m}-08`, monto: 3000000, moneda: 'CRC', cuenta_id: null, comercio: 'telefono', en_presupuesto: true, presupuesto: m });
  await ana.pedir('POST', '/movimientos', { tipo: 'gasto', fecha: `${m}-09`, monto: 500000, moneda: 'CRC', cuenta_id: null, comercio: 'Regalo', en_presupuesto: true, presupuesto: m });
  const comprobar = async () => {
    d = await ver();
    expect(linea(d, 'Carne', 1).real).toBe(0);
    expect(linea(d, 'Carne', 2).real).toBe(3000000);
    expect(linea(d, 'Cocina').real).toBe(6000000);
    expect(linea(d, 'Teléfono').real).toBe(3000000);
    expect([linea(d, 'Paseo', 1).real, linea(d, 'Paseo', 2).real]).toEqual([0, 1000000]);
    expect(d.movimientos.filter((x: Json) => !x.partida_id).map((x: Json) => x.nombre)).toEqual(['Regalo']);
  };
  expect((await ana.pedir('POST', '/meses', { mes: m, reemplazar: true })).estado).toBe(201);
  await comprobar();
  // Igual si primero se borra y después se crea.
  await ana.pedir('DELETE', `/meses/${m}`);
  await ana.pedir('POST', '/meses', { mes: m });
  await comprobar();
  expect((await ana.pedir('GET', '/deudas')).datos.find((x: Json) => x.id === deuda).saldo).toBe(54000000);
  for (const x of d.movimientos.filter((y: Json) => y.tipo !== 'ahorro')) await ana.pedir('DELETE', `/movimientos/${x.id}`);
  await ana.pedir('DELETE', `/meses/${m}`);
  for (const x of (await ana.pedir('GET', '/ahorros')).datos.find((a: Json) => a.id === ahorro).movimientos) await ana.pedir('DELETE', `/ahorros/movimientos/${x.id}`);
  await ana.pedir('DELETE', `/ahorros/${ahorro}`);
  for (const id of fijos) await ana.pedir('DELETE', `/gastos-fijos/${id}`);
  await ana.pedir('DELETE', `/deudas/${deuda}`);
});

it('presupuesto nuevo: en blanco, repetible y reemplazable', async () => {
  const m = sumarMeses(mes, 5);
  expect((await ana.pedir('POST', '/meses', { mes: m, vacio: true, inicial: 900 })).estado).toBe(201);
  const ver = async () => (await ana.pedir('GET', `/meses/${m}`)).datos;
  expect((await ver()).partidas).toEqual([]);
  expect((await ver()).resumen.inicial).toBe(900);
  await ana.pedir('POST', `/meses/${m}/partidas`, { tipo: 'gasto', nombre: 'Gimnasio', categoria_id: null, sobre: false, planeado: 5000, quincena: 1, dia: 3, repetir: true });
  await ana.pedir('POST', `/meses/${m}/catalogo`);
  expect((await ver()).partidas.filter((p: Json) => p.nombre === 'Gimnasio')).toHaveLength(1);
  expect((await ana.pedir('POST', '/meses', { mes: m })).estado).toBe(409);
  expect((await ana.pedir('POST', '/meses', { mes: m, vacio: true, reemplazar: true })).estado).toBe(201);
  expect((await ver()).partidas).toEqual([]);
  await ana.pedir('DELETE', `/meses/${m}`);
});

it('el efectivo es fijo', async () => {
  const e = (await ana.pedir('GET', '/cuentas')).datos.find((c: Json) => c.tipo === 'efectivo');
  expect((await ana.pedir('DELETE', `/cuentas/${e.id}`)).estado).toBe(409);
  expect((await ana.pedir('PUT', `/cuentas/${e.id}/saldo`, { saldo: 1 })).estado).toBe(409);
  expect((await ana.pedir('POST', '/cuentas', { nombre: 'Otra caja', tipo: 'efectivo', activo: true })).estado).toBe(422);
});

it('saldos: suman ingresos, gastos y transferencias desde que se declaran', async () => {
  const crear = async (nombre: string, tipo: string) => (await ana.pedir('POST', '/cuentas', { nombre, tipo, institucion: '', ultimos4: '', alias_wallet: '', color: 1, limite: 0, dia_corte: 0, dia_pago: 0, activo: true })).datos.id as number;
  const saldos = async () => Object.fromEntries((await ana.pedir('GET', '/cuentas')).datos.map((c: Json) => [c.id, c.saldo]));
  const mover = (d: Json) => ana.pedir('POST', '/movimientos', { fecha: hoy(), en_presupuesto: false, ...d });
  const banco = await crear('Banco prueba', 'cuenta');
  const tarjeta = await crear('Tarjeta prueba', 'credito');
  expect((await mover({ tipo: 'gasto', monto: 999, cuenta_id: banco })).estado).toBe(201); // anterior: ya incluido en el saldo
  expect((await saldos())[banco]).toBeNull();
  expect((await ana.pedir('PUT', `/cuentas/${banco}/saldo`, { saldo: 100000 })).estado).toBe(200);
  await ana.pedir('PUT', `/cuentas/${tarjeta}/saldo`, { saldo: -40000 });
  expect((await saldos())[banco]).toBe(100000);
  await mover({ tipo: 'ingreso', monto: 5000, cuenta_id: banco });
  await mover({ tipo: 'gasto', monto: 2000, cuenta_id: tarjeta });
  expect((await mover({ tipo: 'transferencia', monto: 30000, cuenta_id: banco, cuenta_destino_id: tarjeta })).estado).toBe(201);
  const s = await saldos();
  expect(s[banco]).toBe(75000);
  expect(s[tarjeta]).toBe(-12000);
  expect((await mover({ tipo: 'transferencia', monto: 1, cuenta_id: banco, cuenta_destino_id: banco })).estado).toBe(422);
  expect((await ana.pedir('GET', `/movimientos?cuenta=${tarjeta}`)).datos.cantidad).toBe(2);
  expect((await eva2.pedir('PUT', `/cuentas/${banco}/saldo`, { saldo: 1 })).estado).toBe(404);
  expect((await ana.pedir('DELETE', `/cuentas/${tarjeta}`)).estado).toBe(409);
  await ana.pedir('PUT', `/cuentas/${banco}/saldo`, { saldo: null });
  expect((await saldos())[banco]).toBeNull();
});

it('fondos: no quedan en negativo', async () => {
  const { id } = (await ana.pedir('POST', '/fondos', { nombre: 'Colchón', activo: true, inicial: 5000, fecha: hoy() })).datos;
  expect((await ana.pedir('POST', `/fondos/${id}/movimientos`, { fecha: hoy(), monto: -5001 })).estado).toBe(422);
  expect((await ana.pedir('POST', `/fondos/${id}/movimientos`, { fecha: hoy(), monto: -2000 })).estado).toBe(201);
  expect((await ana.pedir('GET', '/fondos')).datos[0].saldo).toBe(3000);
});

it('inicio, tarjetas, reportes y exportación responden', async () => {
  for (const ruta of ['/inicio', '/tarjetas', '/reportes', `/reportes?desde=${sumarMeses(mes, -2)}&hasta=${mes}`, '/meses', '/exportar']) expect((await ana.pedir('GET', ruta)).estado, ruta).toBe(200);
  expect((await ana.pedir('GET', '/reportes?desde=x')).estado).toBe(422);
  await ana.pedir('POST', '/movimientos', { tipo: 'gasto', fecha: hoy(), monto: 100, comercio: '=HYPERLINK("x")', en_presupuesto: true });
  expect((await ana.pedir('GET', '/exportar/movimientos.csv')).datos).toContain(`"'=HYPERLINK(""x"")"`);
});

it('reportes por fechas: solo cuenta esos días, compara con los anteriores y halla lo que se repite', async () => {
  const eli = new Persona();
  await registrar(eli, 'Eli Rojas', 'eli@prueba.test');
  await eli.pedir('POST', '/acceso/entrar', { correo: 'eli@prueba.test', clave });
  const gasto = async (fecha: string, monto: number, comercio: string, en_presupuesto = true) => expect((await eli.pedir('POST', '/movimientos', { tipo: 'gasto', fecha, monto, comercio, en_presupuesto })).estado).toBe(201);
  const dia = sumarDias(hoy(), -1);
  await gasto(dia, 9000, 'Súper');
  await gasto(dia, 2000, 'Soda');
  await gasto(dia, 7000, 'Aparte', false);
  await gasto(sumarDias(dia, -1), 4000, 'Antes');
  for (const m of [0, -1, -2]) await gasto(m ? `${sumarMeses(mes, m)}-05` : hoy(), 3500, 'Películas en línea');
  const r = (await eli.pedir('GET', `/reportes?desde=${dia}&hasta=${dia}`)).datos;
  expect([r.total.gastos, r.anterior.gastos]).toEqual([11_000, 4000]);
  expect(r.mayores.map((m: Json) => m.comercio)).toEqual(['Súper', 'Soda']);
  expect(r.repetidos).toMatchObject([{ comercio: 'Películas en línea', meses: 3, total: 3500 }]);
  expect(r.historia.reduce((t: number, h: Json) => t + h.total, 0)).toBe(9000 + 2000 + 4000 + 3500 * 3);
  expect((await eli.pedir('GET', `/reportes?desde=${hoy()}&hasta=${dia}`)).estado).toBe(422);
  expect((await eli.pedir('GET', `/reportes?desde=${dia}&hasta=${mes}`)).estado).toBe(422);
});

it('lo que tiene menos lo que debe: suma hoy y reconstruye los meses anteriores', async () => {
  const leo = new Persona();
  await registrar(leo, 'Leo Rojas', 'patri@prueba.test');
  await leo.pedir('POST', '/acceso/entrar', { correo: 'patri@prueba.test', clave });
  const crear = async (ruta: string, x: Json) => { const r = await leo.pedir('POST', ruta, x); expect(r.estado, `${ruta}: ${JSON.stringify(r.datos)}`).toBe(201); return r.datos.id; };
  const antes = `${sumarMeses(mes, -1)}-10`;
  const banco = await crear('/cuentas', { nombre: 'Banco', tipo: 'cuenta', saldo: 100_000, activo: true });
  const tarjeta = await crear('/cuentas', { nombre: 'Crédito', tipo: 'credito', saldo: -30_000, activo: true });
  const debito = await crear('/cuentas', { nombre: 'Débito', tipo: 'debito', banco_id: banco, activo: true });
  await crear('/movimientos', { tipo: 'gasto', fecha: antes, monto: 7_000, comercio: 'Viejo', cuenta_id: banco }); // anterior al saldo: ya venía incluido
  await crear('/movimientos', { tipo: 'gasto', fecha: hoy(), monto: 10_000, comercio: 'Súper', cuenta_id: debito });
  await crear('/movimientos', { tipo: 'transferencia', fecha: hoy(), monto: 5_000, comercio: 'Pago', cuenta_id: banco, cuenta_destino_id: tarjeta });
  await crear('/fondos', { nombre: 'Caja', activo: true, inicial: 20_000, fecha: antes });
  const deuda = await crear('/deudas', { nombre: 'Préstamo', moneda: 'CRC', monto_inicial: 50_000, saldo: 50_000, tasa: 0, cuota: 0, dia: 1, inicio: antes, en_presupuesto: false, activo: true });
  await leo.pedir('POST', `/deudas/${deuda}/pagos`, { fecha: hoy(), monto: 8_000, interes: 0 });
  const d = (await leo.pedir('GET', '/patrimonio')).datos;
  expect(d.map((p: Json) => p.mes)).toEqual([sumarMeses(mes, -1), mes]);
  expect(d[1]).toMatchObject({ cuentas: 85_000, tarjetas: -25_000, guardado: 20_000, deudas: -42_000, total: 38_000 });
  expect(d[0]).toMatchObject({ cuentas: 100_000, tarjetas: -30_000, guardado: 20_000, deudas: -50_000, total: 40_000 });
});

it('cambiar la clave con enlace de un solo uso y borrar la cuenta', async () => {
  const id = (await jefa.pedir('GET', '/admin')).datos.usuarios.find((u: Json) => u.nombre === 'Ana').id;
  const { token } = (await jefa.pedir('POST', `/admin/usuarios/${id}/enlace`)).datos;
  expect((await new Persona().pedir('POST', '/acceso/restablecer', { token, clave: 'Otra-clave-larga-1', confirmar: 'Otra-clave-larga-1' })).estado).toBe(200);
  expect((await new Persona().pedir('POST', '/acceso/restablecer', { token, clave: 'Otra-clave-larga-1', confirmar: 'Otra-clave-larga-1' })).estado).toBe(403);
  expect((await ana.pedir('GET', '/inicio')).estado).toBe(401);
  expect((await jefa.pedir('DELETE', `/admin/usuarios/${id}`, { correo: 'otro' })).estado).toBe(422);
  expect((await jefa.pedir('DELETE', `/admin/usuarios/${id}`, { correo: 'ana@prueba.test' })).estado).toBe(200);
  const r = await cliente.execute({ sql: 'SELECT (SELECT COUNT(*) FROM movimientos WHERE user_id = ?) + (SELECT COUNT(*) FROM tokens_api WHERE user_id = ?) n', args: [id, id] });
  expect(r.rows[0]!.n).toBe(0);
});

describe('recordatorios', () => {
  it('avisa una vez antes y otra el día que vence, y calla lo pagado', async () => {
    const { revisarRecordatorios } = await import('../server/recordatorios.ts');
    const eva = new Persona();
    await registrar(eva, 'Eva Mora', 'eva@prueba.test');
    expect((await eva.pedir('POST', '/acceso/entrar', { correo: 'eva@prueba.test', clave })).estado).toBe(200);
    expect((await eva.pedir('POST', '/meses', { mes: '2031-05', vacio: true })).estado).toBe(201);
    const crear = (nombre: string, dia: number, sobre = false, categoria_id: number | null = null) => eva.pedir('POST', '/meses/2031-05/partidas', { tipo: 'gasto', nombre, planeado: 500000, dia, quincena: 1, sobre, categoria_id });
    const luz = await crear('Luz <script>', 10);
    expect(luz.estado).toBe(201);
    await crear('Agua', 25);
    const correos: Json[] = [];
    const revisar = (dia: string, hora = '15:00') => revisarRecordatorios(async (c) => { if (c.para === 'eva@prueba.test') correos.push(c); }, new Date(`2031-05-${dia}T${hora}:00Z`));
    await revisar('05');
    await revisar('08', '10:00'); // 4 a. m. en Costa Rica
    expect(correos).toHaveLength(0);
    await revisar('08');
    await revisar('09');
    expect(correos).toHaveLength(1);
    expect(correos[0].html).not.toContain('<script>');
    expect(correos[0].texto).not.toContain('Agua');
    await revisar('10');
    await revisar('10', '20:00');
    expect(correos).toHaveLength(2);
    expect(correos[1].asunto).toContain('vence hoy');
    // Un fallo del servidor de correo no lo da por enviado.
    await revisarRecordatorios(async () => { throw new Error('caído'); }, new Date('2031-05-22T15:00:00Z'));
    await revisar('22');
    expect(correos).toHaveLength(3);
    expect(correos[2].texto).toContain('Agua');
    expect((await eva.pedir('PUT', '/recordatorios', { activo: false, dias: 3 })).estado).toBe(200);
    await revisar('25');
    expect(correos).toHaveLength(3);
    expect((await eva.pedir('POST', '/recordatorios/prueba')).estado).toBe(409);
    expect((await eva.pedir('PUT', '/recordatorios', { activo: true, dias: 99 })).estado).toBe(422);
  });
  it('recuerda la tarjeta hasta que se paga', async () => {
    const { pagosPendientes } = await import('../server/recordatorios.ts');
    const id = (await jefa.pedir('GET', '/admin')).datos.usuarios.find((x: Json) => x.correo === 'otra@prueba.test').id;
    const t = (await eva2.pedir('POST', '/cuentas', { nombre: 'Tarjeta con pago', tipo: 'credito', color: 1, dia_corte: 0, dia_pago: 12, activo: true })).datos.id;
    const b = (await eva2.pedir('POST', '/cuentas', { nombre: 'Banco del pago', tipo: 'cuenta', color: 1, dia_corte: 0, dia_pago: 0, activo: true })).datos.id;
    const hay = async () => (await pagosPendientes(id, 3, '2031-06-10')).some((p) => p.nombre === 'Tarjeta con pago');
    expect(await hay()).toBe(true);
    expect((await eva2.pedir('POST', '/movimientos', { tipo: 'transferencia', fecha: '2031-06-09', monto: 1000, cuenta_id: b, cuenta_destino_id: t, en_presupuesto: false })).estado).toBe(201);
    expect(await hay()).toBe(false);
  });
});

describe('detalle de un movimiento', () => {
  it('trae su contexto y no se ve desde otra cuenta', async () => {
    const m = (await eva2.pedir('POST', '/movimientos', { tipo: 'gasto', fecha: '2031-06-09', monto: 1000, comercio: 'Tienda única', en_presupuesto: false })).datos.id;
    await eva2.pedir('POST', '/movimientos', { tipo: 'gasto', fecha: '2031-06-08', monto: 3000, comercio: 'Tienda única', en_presupuesto: false });
    const d = (await eva2.pedir('GET', `/movimientos/${m}`)).datos;
    expect(d.movimiento.id).toBe(m);
    expect(d.historial).toEqual({ veces: 2, total: 4000 });
    expect(d.otras).toHaveLength(1);
    const eva = new Persona();
    await eva.pedir('POST', '/acceso/entrar', { correo: 'eva@prueba.test', clave });
    expect((await eva.pedir('GET', `/movimientos/${m}`)).estado).toBe(404);
  });
});

describe('tarea diaria', () => {
  it('no corre sin la clave', async () => {
    expect((await new Persona().pedir('GET', '/tareas/diaria')).estado).toBe(401);
    expect((await new Persona().pedir('GET', '/tareas/diaria', undefined, { authorization: 'Bearer ' })).estado).toBe(401);
  });
});

describe('administración y monedas', () => {
  it('quien administra no lleva finanzas, y crea y corrige cuentas', async () => {
    for (const ruta of ['/movimientos', '/meses', '/inicio', '/exportar']) expect((await jefa.pedir('GET', ruta)).estado, ruta).toBe(403);
    expect((await jefa.pedir('POST', '/admin/usuarios', { nombre: 'X', correo: 'otra@prueba.test' })).estado).toBe(409);
    expect((await eva2.pedir('POST', '/admin/usuarios', { nombre: 'X', correo: 'x@prueba.test' })).estado).toBe(403);
    const { id } = (await jefa.pedir('POST', '/admin/usuarios', { nombre: 'Leo', correo: 'leo@prueba.test' })).datos;
    expect((await jefa.pedir('PUT', `/admin/usuarios/${id}`, { correo: 'otra@prueba.test' })).estado).toBe(409);
    expect((await jefa.pedir('PUT', `/admin/usuarios/${id}`, { correo: 'leonardo@prueba.test', nombre: 'Leonardo' })).estado).toBe(200);
    const otra = (await jefa.pedir('GET', '/admin')).datos.usuarios.find((u: Json) => u.nombre === 'Otra').id;
    expect((await jefa.pedir('PUT', `/admin/usuarios/${otra}`, { rol: 'superadmin' })).estado).toBe(409); // ya lleva sus finanzas
  });
  it('cada quien maneja sus monedas', async () => {
    const anotar = async (moneda: string) => (await eva2.pedir('POST', '/movimientos', { tipo: 'gasto', fecha: hoy(), monto: 1000, moneda })).datos.id;
    const crc = async (id: number) => (await eva2.pedir('GET', `/movimientos/${id}`)).datos.movimiento.monto_crc;
    const antes = await anotar('MXN');
    expect(await crc(antes)).toBe(0);
    expect((await eva2.pedir('PUT', '/tasas/MXN', { compra: 24, venta: 25.5 })).estado).toBe(200);
    expect(await crc(antes)).toBe(25500); // se completa solo
    await eva2.pedir('PUT', '/tasas/MXN', { compra: 28, venta: 30 });
    expect(await crc(antes)).toBe(25500); // lo ya convertido no cambia
    expect(await crc(await anotar('MXN'))).toBe(30000); // un gasto usa la venta
    const ingreso = (await eva2.pedir('POST', '/movimientos', { tipo: 'ingreso', fecha: hoy(), monto: 1000, moneda: 'MXN' })).datos.id;
    expect(await crc(ingreso)).toBe(28000); // un ingreso, la compra
    expect((await eva2.pedir('PUT', '/tasas/MXN', { compra: 30, venta: 28 })).estado).toBe(422);
    expect((await eva2.pedir('PUT', '/tasas/MXN', { compra: 30 })).estado).toBe(422);
    expect((await eva2.pedir('PUT', '/tasas/EUR', { automatica: true })).estado).toBe(422); // de Hacienda, solo el dólar
    expect((await eva2.pedir('PUT', '/tasas/MXN', { automatica: true })).estado).toBe(422);
    expect((await eva2.pedir('PUT', '/tasas/CRC', { compra: 1, venta: 1 })).estado).toBe(422);
    expect((await eva2.pedir('PUT', '/tasas/XXX', { compra: 1, venta: 1 })).estado).toBe(422);
    expect((await eva2.pedir('DELETE', '/tasas/MXN')).estado).toBe(200);
    expect((await eva2.pedir('GET', '/tasas')).datos).toEqual([]);
  });
  it('cambiar el correo pide la contraseña', async () => {
    expect((await eva2.pedir('PUT', '/acceso/perfil', { nombre: 'Otra', correo: 'nueva@prueba.test', actual: 'mala' })).estado).toBe(403);
    expect((await eva2.pedir('PUT', '/acceso/perfil', { nombre: 'Otra', correo: 'nueva@prueba.test', actual: clave })).estado).toBe(200);
    expect((await new Persona().pedir('POST', '/acceso/entrar', { correo: 'nueva@prueba.test', clave })).estado).toBe(200);
  });
  it('una lista se carga al mes elegido o a ninguno, con el costo exacto', async () => {
    const id = (await eva2.pedir('POST', '/listas', { nombre: 'Feria' })).datos.id;
    const art = (await eva2.pedir('POST', `/listas/${id}/articulos`, { nombre: 'Mango', cantidad: 3, precio: 100 })).datos.id;
    await eva2.pedir('PUT', `/listas/${id}/articulos/${art}`, { nombre: 'Mango', cantidad: 3, precio: 33333, costo: 100000, en_canasto: true });
    expect((await eva2.pedir('GET', `/listas/${id}`)).datos.lista).toMatchObject({ canasto: 100000, mes: '' });
    expect((await eva2.pedir('POST', `/listas/${id}/pagar`, { monto: 100000, fecha: hoy(), en_presupuesto: false })).estado).toBe(200);
    const m = (await eva2.pedir('GET', '/movimientos')).datos.filas.find((x: Json) => x.comercio === 'Feria');
    expect(m).toMatchObject({ en_presupuesto: 0, partida_id: null });
  });
});

describe('dinero prestado', () => {
  const ayer = sumarDias(hoy(), -1);
  let persona = 0;
  const prestar = (x: Json) => eva2.pedir('POST', '/prestamos', { deudor_id: persona, concepto: 'Moto', monto: 100_000_00, inicio: ayer, ...x });
  const ver = async (id: number) => (await eva2.pedir('GET', '/prestamos')).datos.prestamos.find((p: Json) => p.id === id);
  it('sin tasa no genera intereses, y los abonos no pasan de lo que debe', async () => {
    persona = (await eva2.pedir('POST', '/prestamos/deudores', { nombre: 'Rosa Vega' })).datos.id;
    const { id } = (await prestar({ tasa: 0, tasa_mora: 40 })).datos;
    expect((await ver(id)).tasa_mora).toBe(0);
    const a = await eva2.pedir('POST', `/prestamos/${id}/abonos`, { fecha: hoy(), monto: 30_000_00, medio: 'SINPE Móvil' });
    expect(a.estado).toBe(201);
    expect((await eva2.pedir('POST', `/prestamos/${id}/abonos`, { fecha: hoy(), monto: 70_000_01 })).estado).toBe(422);
    expect((await eva2.pedir('POST', `/prestamos/${id}/abonos`, { fecha: sumarDias(hoy(), 1), monto: 1 })).estado).toBe(422);
    expect((await eva2.pedir('PUT', `/prestamos/abonos/${a.datos.id}`, { fecha: hoy(), monto: 100_000_01 })).estado).toBe(422);
    expect((await ver(id)).abonos[0].medio).toBe('SINPE Móvil');
    expect((await eva2.pedir('POST', `/prestamos/abonos/${a.datos.id}/correo`, { pdf: 'PGh0bWw+' })).estado).toBe(422);
    expect((await ver(id)).estado).toMatchObject({ total: 70_000_00, interes: 0, mora: 0, abonado: 30_000_00 });
    expect((await eva2.pedir('GET', '/inicio')).datos.le_deben).toBe(70_000_00);
    expect((await eva2.pedir('PUT', `/prestamos/${id}`, { deudor_id: persona, concepto: 'Moto', monto: 20_000_00, inicio: ayer })).estado).toBe(422);
    expect((await eva2.pedir('DELETE', `/prestamos/deudores/${persona}`)).estado).toBe(409);
    // El préstamo no tiene cuotas: no se guarda ninguna.
    expect((await eva2.pedir('PUT', `/prestamos/abonos/${a.datos.id}`, { fecha: hoy(), monto: 30_000_00, cuota: 3 })).estado).toBe(200);
    expect((await ver(id)).abonos[0].cuota).toBeNull();
    expect((await eva2.pedir('DELETE', `/prestamos/abonos/${a.datos.id}`)).estado).toBe(200);
    expect((await ver(id)).estado.total).toBe(100_000_00);
    expect((await eva2.pedir('DELETE', `/prestamos/${id}`)).estado).toBe(200);
  });
  it('nadie ve ni toca lo prestado por otra persona', async () => {
    const { id } = (await prestar({})).datos;
    const ajena = new Persona();
    expect((await ajena.pedir('POST', '/acceso/entrar', { correo: 'eva@prueba.test', clave })).estado).toBe(200);
    expect((await ajena.pedir('GET', '/prestamos')).datos).toMatchObject({ deudores: [], prestamos: [], correos: [] });
    expect((await ajena.pedir('POST', '/prestamos', { deudor_id: persona, concepto: 'X', monto: 1, inicio: ayer })).estado).toBe(422);
    for (const [m, r, d] of [['PUT', `/prestamos/${id}`, { deudor_id: persona, concepto: 'X', monto: 1, inicio: ayer }], ['POST', `/prestamos/${id}/abonos`, { fecha: hoy(), monto: 1 }], ['DELETE', `/prestamos/${id}`, undefined],
      ['PUT', `/prestamos/deudores/${persona}`, { nombre: 'X' }], ['POST', `/prestamos/deudores/${persona}/correo`, { tipo: 'estado', mensaje: '', enviar: false }]] as const) expect((await ajena.pedir(m, r, d)).estado, r).toBeGreaterThanOrEqual(404);
    expect((await jefa.pedir('GET', '/prestamos')).estado).toBe(403);
    expect((await ver(id)).monto).toBe(100_000_00);
    await eva2.pedir('DELETE', `/prestamos/${id}`);
  });
  it('recuerda el pago a quien debe, según su forma de pago', async () => {
    const { revisarCobros } = await import('../server/cobros.ts');
    const correos: Json[] = [];
    const correr = (dia: string, hora = '15:00') => revisarCobros(async (c) => { correos.push(c); }, new Date(`${dia}T${hora}:00Z`));
    const plan = { forma: 'mensual', cuota: 40_000_00, dia1: 30, plan_desde: '2031-01-01', primera: '2031-01-30', dias_aviso: 3, insistir: 7, recordar: true, concepto: 'Moto <img>' };
    expect((await prestar(plan)).estado).toBe(422); // falta el correo de la persona
    expect((await eva2.pedir('PUT', `/prestamos/deudores/${persona}`, { nombre: 'Rosa Vega', correo: 'no-es-correo' })).estado).toBe(422);
    expect((await eva2.pedir('PUT', `/prestamos/deudores/${persona}`, { nombre: 'Rosa Vega', correo: 'rosa@prueba.test' })).estado).toBe(200);
    await eva2.pedir('PUT', '/perfil', { nombre: 'Otra', como_pagar: 'SINPE 8888-0000' });
    const { id } = (await prestar(plan)).datos;
    const otro = (await prestar({ ...plan, concepto: 'Celular', monto: 40_000_00, recordar: false })).datos.id;
    await correr('2031-01-26');
    await correr('2031-01-27', '10:00'); // 4 a. m. en Costa Rica
    expect(correos).toHaveLength(0);
    await correr('2031-01-27'); await correr('2031-01-28');
    expect(correos).toHaveLength(1);
    expect(correos[0]).toMatchObject({ para: 'rosa@prueba.test', de: 'Otra', responder: 'nueva@prueba.test' });
    expect(correos[0].texto).toContain('40\u00a0000,00');
    expect(correos[0].texto).toContain('SINPE 8888-0000');
    expect(correos[0].texto).not.toMatch(/inter[eé]s|Celular/i);
    expect(correos[0].html).not.toContain('<img>');
    await correr('2031-01-30'); await correr('2031-01-30', '20:00'); await correr('2031-02-02');
    expect(correos).toHaveLength(2);
    expect(correos[1].asunto).toContain('vence hoy');
    await correr('2031-02-06'); await correr('2031-02-08');
    expect(correos).toHaveLength(3); // insiste a la semana de atraso
    expect(correos[2].texto).toContain('atrasado');
    expect((await eva2.pedir('GET', '/prestamos')).datos.correos).toHaveLength(3);
    // Un fallo no lo da por enviado; una persona inactiva no recibe nada.
    await revisarCobros(async () => { throw new Error('caído'); }, new Date('2031-02-13T15:00:00Z'));
    await correr('2031-02-13');
    expect(correos).toHaveLength(4);
    await eva2.pedir('PUT', `/prestamos/deudores/${persona}`, { nombre: 'Rosa Vega', correo: 'rosa@prueba.test', activo: false });
    await correr('2031-02-27');
    expect(correos).toHaveLength(4);
    const vista = await eva2.pedir('POST', `/prestamos/deudores/${persona}/correo`, { tipo: 'estado', mensaje: 'Gracias', enviar: false });
    expect(vista.datos.texto).toContain('Celular');
    expect(vista.datos.mensaje).toContain('*Celular*');
    // El estado de cuenta sale siempre con su PDF, y a la persona no se le dice por qué medio pagó.
    await eva2.pedir('POST', `/prestamos/${otro}/abonos`, { fecha: hoy(), monto: 1_000_00, medio: 'Banco Popular' });
    const enviados: Json[] = [];
    sustituirEnvio(async (c) => { enviados.push(c); });
    const enviar = (pdf: string) => eva2.pedir('POST', `/prestamos/deudores/${persona}/correo`, { tipo: 'estado', prestamo_id: otro, mensaje: '', enviar: true, pdf });
    expect((await enviar('')).estado).toBe(422);
    expect((await enviar(Buffer.from('<html>').toString('base64'))).estado).toBe(422);
    expect((await enviar(Buffer.from('%PDF-1.4 prueba').toString('base64'))).estado).toBe(200);
    sustituirEnvio();
    expect(enviados).toHaveLength(1);
    expect(enviados[0].adjunto.nombre).toMatch(/^Estado-de-cuenta-.*\.pdf$/);
    expect(enviados[0].html + enviados[0].texto).not.toContain('Banco Popular');
    expect((await eva2.pedir('POST', `/prestamos/deudores/${persona}/correo`, { tipo: 'estado', mensaje: '', enviar: true })).estado).toBe(409); // en las pruebas no hay correo
    for (const x of [id, otro]) await eva2.pedir('DELETE', `/prestamos/${x}`);
    expect((await eva2.pedir('DELETE', `/prestamos/deudores/${persona}`)).estado).toBe(200);
  });
});
