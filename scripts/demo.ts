// Levanta Caudal con una base aparte (data/demo.db) y datos ficticios, en el puerto 8790.
// Cada vez se crea de nuevo. No toca su base real. La contraseña se genera al azar o se toma de DEMO_CLAVE.
import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
if (process.env.NODE_ENV === 'production') throw new Error('La demostración no se usa en producción.');
for (const s of ['', '-wal', '-shm']) rmSync(`data/demo.db${s}`, { force: true });
Object.assign(process.env, { DATABASE_URL: 'file:./data/demo.db', HOST: '127.0.0.1', PORT: '8790', PUBLIC_URL: '' });

const { db, migrar, transaccion } = await import('../server/db.ts');
const { crearHash } = await import('../server/seguridad.ts');
const { sembrarUsuario, sugerirCategorias } = await import('../server/semillas.ts');
const { insertar } = await import('../server/crud.ts');
const { traerCatalogo } = await import('../server/mes.ts');
const { aprender, normalizar } = await import('../server/comercios.ts');
const { calcularSalario, AJUSTES_INICIALES } = await import('../shared/planilla.ts');
const { ajustesDe, crearEmpresa, leerEmpresas, rubrosDe } = await import('../server/empresas.ts');
const { fechaEnMes, hoy, sumarDias, sumarMeses, mesDe } = await import('../shared/fechas.ts');

await migrar();
const clave = process.env.DEMO_CLAVE || randomBytes(9).toString('base64url');
const ahora = new Date().toISOString();
const usuario = async (correo: string, nombre: string, rol: string, estado: string) =>
  (await db.correr('INSERT INTO usuarios (correo, nombre, clave_hash, rol, estado, creado) VALUES (?, ?, ?, ?, ?, ?)', [correo, nombre, await crearHash(clave), rol, estado, ahora])).id;
const uid = await usuario('demo@caudal.test', 'Valeria Mora', 'usuario', 'activo');
await usuario('admin@caudal.test', 'Administración', 'superadmin', 'activo');
await usuario('andres@caudal.test', 'Andrés Solano', 'usuario', 'pendiente');
await usuario('lucia@caudal.test', 'Lucía Vargas', 'usuario', 'activo');

const mes = mesDe(hoy());
let semilla = 7;
const azar = (n: number) => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return Math.floor(semilla / 4096) % n; };
const col = (n: number) => n * 100;
await transaccion(async (t) => {
  await sembrarUsuario(t, uid); await sugerirCategorias(t, uid);
  await crearEmpresa(t, uid, { nombre: 'UNA', sector: 'publica', pension: 'jupema', puesto: 'Profesora', activo: 1 });
  await crearEmpresa(t, uid, { nombre: 'Academia Ejemplo S. A.', sector: 'privada', pension: 'ccss', puesto: 'Profesora de inglés', activo: 1 });
  await insertar(t, 'tasas_usuario', uid, { moneda: 'USD', automatica: 1, fecha: hoy() });
  await insertar(t, 'tasas_usuario', uid, { moneda: 'EUR', compra: 528, venta: 561.5, fecha: hoy() });
  const cats = new Map((await t.todos<{ id: number; nombre: string }>('SELECT id, nombre FROM categorias WHERE user_id = ?', [uid])).map((c) => [c.nombre, c.id]));
  const c = (n: string) => cats.get(n)!;
  const cuenta = (nombre: string, tipo: string, color: number, ultimos4 = '', institucion = '', limite = 0) => insertar(t, 'cuentas', uid, { nombre, tipo, color, ultimos4, institucion, limite, dia_corte: limite ? 18 : 0, dia_pago: limite ? 3 : 0, alias_wallet: nombre, alias_norm: normalizar(nombre) });
  const visa = await cuenta('Visa Azul', 'credito', 1, '4417', 'Banco Ejemplo', col(1_200_000));
  const master = await cuenta('Mastercard Viajes', 'credito', 7, '9032', 'Banco Muestra', col(800_000));
  const planilla = await cuenta('Cuenta planilla', 'cuenta', 3, '', 'Banco Ejemplo');
  await insertar(t, 'cuentas', uid, { nombre: 'Ahorros en dólares', tipo: 'cuenta', color: 6, institucion: 'Banco Muestra', moneda: 'USD', saldo_ref: col(320), saldo_fecha: hoy() });
  const debito = await cuenta('Débito planilla', 'debito', 3, '2085', 'Banco Ejemplo');
  await t.correr('UPDATE cuentas SET banco_id = ? WHERE id IN (?, ?)', [planilla, debito, visa]);
  await insertar(t, 'ingresos', uid, { nombre: 'Salario I quincena', fuente: 'Empresa Ejemplo', monto: col(420_000), quincena: 1, dia: 15, desde: sumarMeses(mes, -8) });
  await insertar(t, 'ingresos', uid, { nombre: 'Salario II quincena', fuente: 'Empresa Ejemplo', monto: col(505_000), quincena: 2, dia: 30, desde: sumarMeses(mes, -8) });
  await insertar(t, 'ingresos', uid, { nombre: 'Clases de inglés', fuente: 'Particular', monto: col(85_000), quincena: 1, dia: 5, desde: sumarMeses(mes, -8) });
  const gasto = (nombre: string, cat: string, monto: number, dia: number, sobre = 0) => insertar(t, 'gastos_fijos', uid, { nombre, categoria_id: c(cat), monto: col(monto), dia, quincena: dia <= 15 ? 1 : 2, sobre });
  await gasto('Alquiler', 'Casa', 265_000, 2); await gasto('Electricidad', 'Recibos', 24_000, 12); await gasto('Agua', 'Recibos', 9_500, 16); await gasto('Internet y celular', 'Recibos', 38_000, 27);
  await insertar(t, 'gastos_fijos', uid, { nombre: 'Seguro del carro', categoria_id: c('Transporte'), monto: col(96_000), dia: 10, quincena: 1, cada_meses: 6, desde: sumarMeses(mes, -4) });
  await gasto('Música y series', 'Suscripciones', 11_200, 8); await gasto('Supermercado', 'Supermercado', 150_000, 1, 1); await gasto('Gasolina y buses', 'Transporte', 60_000, 1, 1); await gasto('Comer fuera', 'Comer fuera', 45_000, 1, 1);
  await insertar(t, 'deudas', uid, { nombre: 'Préstamo del carro', acreedor: 'Cooperativa Ejemplo', monto_inicial: col(4_500_000), saldo: col(2_870_000), tasa: 11.5, cuota: col(98_500), dia: 20, inicio: `${sumarMeses(mes, -22)}-20` });
  await insertar(t, 'deudas', uid, { nombre: 'Préstamo personal', acreedor: 'Cooperativa Ejemplo', monto_inicial: col(1_200_000), saldo: col(640_000), tasa: 14, cuota: col(42_000), dia: 30, inicio: `${sumarMeses(mes, -14)}-28`, en_presupuesto: 0, en_planilla: 1 });
  await insertar(t, 'deudas', uid, { nombre: 'Refrigeradora', acreedor: 'Tienda Muestra', monto_inicial: col(380_000), saldo: col(265_000), tasa_sabida: 0, cuota: col(24_500), dia: 8, inicio: `${sumarMeses(mes, -5)}-08`, en_presupuesto: 0 });
  await insertar(t, 'ahorros', uid, { nombre: 'Viaje a Monteverde', meta: col(480_000), cuota: col(20_000), frecuencia: 'quincenal', dia1: 15, dia2: 30, inicio: `${sumarMeses(mes, -7)}-01`, fin: `${sumarMeses(mes, 4)}-28`, color: 3 });
  await insertar(t, 'ahorros', uid, { nombre: 'Marchamo', meta: col(180_000), cuota: col(15_000), frecuencia: 'mensual', dia1: 16, dia2: 28, inicio: `${sumarMeses(mes, -6)}-01`, fin: `${sumarMeses(mes, 5)}-28`, color: 2 });
  const fondo = await insertar(t, 'fondos', uid, { nombre: 'Emergencias', lugar: 'Cuenta aparte', color: 1 });
  await insertar(t, 'fondo_movimientos', uid, { fondo_id: fondo, fecha: `${sumarMeses(mes, -5)}-03`, monto: col(600_000), nota: 'Saldo inicial' });
  await insertar(t, 'fondo_movimientos', uid, { fondo_id: fondo, fecha: `${sumarMeses(mes, -1)}-11`, monto: col(-45_000), nota: 'Llanta nueva', categoria_id: c('Transporte') });

  const comercios: [string, string, number, number][] = [['Súper La Colina', 'Supermercado', 14_000, visa], ['Feria del agricultor', 'Supermercado', 8_000, debito], ['Gasolinera El Cruce', 'Transporte', 15_000, visa], ['Soda Doña Flor', 'Comer fuera', 3_800, debito], ['Café Barrio Norte', 'Comer fuera', 5_200, master], ['Farmacia Central', 'Salud', 9_500, visa], ['Librería El Estudiante', 'Educación', 7_300, master], ['Cine Plaza', 'Entretenimiento', 8_900, master]];
  for (const [n, k] of comercios) await aprender(t, uid, n, c(k));
  for (let atras = 7; atras >= 0; atras -= 1) {
    const m = sumarMeses(mes, -atras);
    await insertar(t, 'meses', uid, { mes: m, cerrado: atras > 0 ? 1 : 0, inicial: atras > 0 ? 0 : col(430_000) });
    await traerCatalogo(t, uid, m);
    for (const p of await t.todos<{ id: number; tipo: string; ref_id: number; sobre: number; nombre: string; categoria_id: number | null; planeado: number; dia: number }>('SELECT * FROM partidas WHERE user_id = ? AND mes = ? AND sobre = 0', [uid, m])) {
      const fecha = fechaEnMes(m, p.dia);
      if (fecha > hoy() || (atras === 0 && p.nombre === 'Agua')) continue;
      if (p.tipo === 'ahorro') await insertar(t, 'ahorro_movimientos', uid, { ahorro_id: p.ref_id, fecha, monto: p.planeado, fecha_cuota: fecha, partida_id: p.id });
      else await insertar(t, 'movimientos', uid, { tipo: p.tipo === 'ingreso' ? 'ingreso' : 'gasto', fecha, mes: m, monto: p.planeado, monto_crc: p.planeado, categoria_id: p.categoria_id, cuenta_id: debito, comercio: p.nombre, origen: 'presupuesto', partida_id: p.id, creado: ahora });
      await t.correr('UPDATE partidas SET hecho = 1 WHERE id = ?', [p.id]);
    }
    for (let i = 0; i < 20; i += 1) {
      const fecha = fechaEnMes(m, 1 + azar(28));
      if (fecha > hoy()) continue;
      const [comercio, cat, base, cuenta_id] = comercios[azar(comercios.length)]!;
      const monto = col(Math.round((base * (0.6 + azar(90) / 100)) / 50) * 50);
      await insertar(t, 'movimientos', uid, { tipo: 'gasto', fecha, hora: `${8 + azar(12)}`.padStart(2, '0') + `:${10 + azar(49)}`, mes: m, monto, monto_crc: monto, categoria_id: c(cat), cuenta_id, comercio, origen: 'atajo', creado: ahora });
    }
  }
  for (const [comercio, monto, cuenta_id] of [['Súper La Colina', 12_380, visa], ['Ferretería Los Pinos', 18_450, visa], ['Tienda Aurora', 23_900, master]] as const) await insertar(t, 'compras_wallet', uid, { fecha: hoy(), hora: '09:41', monto: col(monto), cuenta_id, categoria_id: comercio.startsWith('Súper') ? c('Supermercado') : null, comercio, creado: ahora });
  await insertar(t, 'compras_wallet', uid, { fecha: hoy(), hora: '11:20', monto: col(18), moneda: 'USD', monto_texto: 'US$18.00', tarjeta: 'Visa Débito •• 3222', comercio: 'Libros en línea', creado: ahora });
  await insertar(t, 'compras_wallet', uid, { fecha: hoy(), hora: '12:05', monto: col(25), moneda: 'CRC', moneda_indicada: 0, monto_texto: '25.00', tarjeta: 'Visa Azul', cuenta_id: visa, comercio: 'Tienda del aeropuerto', creado: ahora });
});
for (const [nombre, saldo] of [['Visa Azul', -412_300], ['Mastercard Viajes', -186_900], ['Cuenta planilla', 538_400]] as const)
  await db.correr('UPDATE cuentas SET saldo_ref = ?, saldo_fecha = ?, saldo_mov = (SELECT MAX(id) FROM movimientos) WHERE user_id = ? AND nombre = ?', [col(saldo), hoy(), uid, nombre]);
for (const [e, sueldo] of (await leerEmpresas(db, uid)).map((x, i) => [x, i ? 320_000 : 1_090_000] as const)) {
const rubros = await rubrosDe(db, uid, e.id);
for (let atras = 7; atras >= 0; atras -= 1) {
  const m = sumarMeses(mes, -atras);
  if (atras === 0) continue; // el del mes queda por registrar
  const entrada = { base: sueldo, otros_ingresos: 0, otras_deducciones: 0, primera: null, rubros: {} };
  const r = calcularSalario(entrada, rubros, ajustesDe(e));
  await insertar(db, 'salarios', uid, { empresa_id: e.id, anio: Number(m.slice(0, 4)), mes: Number(m.slice(5)), fecha_pago: fechaEnMes(m, 30), bruto: col(r.bruto), de_ley: Math.round(r.de_ley * 100), voluntarias: 0, renta: Math.round(r.renta * 100), neto: Math.round(r.neto * 100), primera: Math.round(r.primera * 100), segunda: Math.round(r.neto * 100) - Math.round(r.primera * 100), componentes: JSON.stringify(r.componentes), entrada: JSON.stringify(entrada) });
}
}
const cartera = (await db.uno<{ id: number }>("SELECT id FROM partidas WHERE user_id = ? AND mes = ? AND nombre = 'Supermercado'", [uid, mes]))!.id;
const lista = async (nombre: string, partida_id: number | null, articulos: [string, number, number, number, string?][], x: Record<string, string | number> = {}) => {
  const id = await insertar(db, 'listas', uid, { nombre, partida_id, mes: partida_id ? mes : '', periodo: mes, creada: hoy(), ...x });
  for (const [n, cantidad, precio, en_canasto, lugar] of articulos) await insertar(db, 'lista_articulos', uid, { lista_id: id, nombre: n, cantidad, precio: col(precio), en_canasto, lugar: lugar ?? '' });
};
await lista('Súper de la quincena', cartera, [['Arroz 2 kg', 1, 2_450, 1], ['Frijoles', 2, 1_350, 1], ['Leche', 6, 890, 1], ['Huevos', 1, 3_200, 0], ['Café molido', 1, 4_100, 0], ['Jabón de lavar', 1, 0, 0]], { lugar: 'Súper La Colina' });
await lista('Súper de inicio de mes', null, [['Arroz 2 kg', 2, 2_390, 1], ['Café molido', 1, 3_950, 1], ['Aguacates', 1.5, 1_800, 1, 'Feria del agricultor'], ['Culantro', 2, 300, 1, 'Feria del agricultor'], ['Mantequilla', 1, 0, 0]], { lugar: 'Súper La Colina', cerrada: `${mes}-01`, total: col(12_100) });
await lista('Ferretería', null, [['Bombillos', 3, 1_800, 0], ['Silicón', 1, 2_600, 0]]);
const persona = (nombre: string, correo: string, extra = {}) => insertar(db, 'deudores', uid, { nombre, correo, ...extra });
const prestar = async (deudor_id: number, concepto: string, monto: number, atras: number, x: Record<string, string | number>, abonos: [number, number, number?][]) => {
  const inicio = sumarDias(hoy(), -atras);
  const id = await insertar(db, 'prestamos', uid, { deudor_id, concepto, monto: col(monto), inicio, plan_desde: inicio, ...x });
  for (const [dias, pago, cuota] of abonos) await insertar(db, 'prestamo_abonos', uid, { prestamo_id: id, cuota: cuota ?? null, fecha: sumarDias(hoy(), -dias), monto: col(pago), medio: 'SINPE Móvil' });
};
const marta = await persona('Marta Quesada Rojas', 'marta@caudal.test', { cedula: '1-1111-1111', telefono: '8888-0000', direccion: 'Heredia, San Rafael' });
const diego = await persona('Diego Arias Mora', '');
await prestar(marta, 'Arreglo del carro', 300_000, 65, { forma: 'quincenal', cuota: col(40_000), primera: sumarDias(hoy(), -48), dia1: 15, dia2: 30, recordar: 1 }, [[48, 40_000], [33, 25_000], [20, 30_000, 0]]);
await prestar(marta, 'Equipo para el negocio', 900_000, 100, { tasa: 24, tasa_mora: 30, forma: 'mensual', cuotas: 12, dia1: Number(sumarDias(hoy(), 5).slice(8)), primera: fechaEnMes(sumarMeses(mes, -2), Number(sumarDias(hoy(), 5).slice(8))), recordar: 1 }, [[55, 95_000], [26, 86_000]]);
await prestar(diego, 'Matrícula', 120_000, 30, {}, [[12, 25_000]]);
await db.correr("INSERT INTO ajustes_usuario (user_id, clave, valor) VALUES (?, 'prestamista', ?)", [uid, JSON.stringify({ como_pagar: 'SINPE Móvil 8888-1234', cedula: '2-2222-2222' })]);
console.log(`\nDemostración: demo@caudal.test o admin@caudal.test  clave: ${clave}\n`);
await import('../server/index.ts');
