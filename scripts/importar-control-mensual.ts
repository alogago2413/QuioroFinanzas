// Copia los datos del Control Mensual en Python a la primera cuenta personal de Quioro.
// Uso: npm run importar -- "C:\ruta\ControlMensual\data\control_casa.db"
// La base original se abre en solo lectura. Lo prestado a otras personas se trae aparte: npm run importar:prestamos.
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { AJUSTES_INICIALES, type AjustesPlanilla, type Componente } from '../shared/planilla.ts';
import { diaDe, mesDe } from '../shared/fechas.ts';
import { normalizar } from '../server/comercios.ts';
import { insertar } from '../server/crud.ts';
import { cliente, migrar, transaccion } from '../server/db.ts';

type Fila = Record<string, string | number | null>;
const ruta = process.argv[2];
if (!ruta || !existsSync(ruta)) {
  console.error('Indique la ruta de control_casa.db. Ejemplo: npm run importar -- "C:\\ControlMensual\\data\\control_casa.db"');
  process.exit(1);
}
const origen = new DatabaseSync(ruta, { readOnly: true });
const leer = (sql: string) => origen.prepare(sql).all() as Fila[];
const cent = (v: unknown) => Math.round((Number(v) || 0) * 100);
const txt = (v: unknown) => String(v ?? '').trim();
const quin = (v: unknown): 1 | 2 => (txt(v) === 'primera' || txt(v) === 'ambas' ? 1 : 2);
const diaOk = (v: unknown, def: number) => { const n = Math.trunc(Number(v)); return n >= 1 && n <= 31 ? n : def; };
const mon = (v: unknown) => (['USD', 'EUR'].includes(txt(v)) ? txt(v) : 'CRC');

const ICONOS: [RegExp, string][] = [[/recib|servic/i, 'recibo'], [/casa|hogar|alquil/i, 'casa'], [/super|aliment|comida/i, 'carrito'], [/transp|carro|vehic|moto|gasol/i, 'carro'],
  [/salud|medic/i, 'salud'], [/educ|estud|univers/i, 'libro'], [/entret|ocio|paseo/i, 'boleto'], [/suscrip/i, 'repetir'], [/presta|credit|tarjet/i, 'tarjeta']];

await migrar();
const ahora = new Date().toISOString();
const conteo: Record<string, number> = {};
const suma = (k: string, n = 1) => { conteo[k] = (conteo[k] ?? 0) + n; };

await transaccion(async (t) => {
  let uid = (await t.uno<{ id: number }>("SELECT id FROM usuarios WHERE rol = 'usuario' ORDER BY id LIMIT 1"))?.id;
  if (!uid) {
    // Queda sin clave: el superadministrador le pone el correo y genera el enlace para la contraseña.
    uid = (await t.correr("INSERT INTO usuarios (correo, nombre, rol, estado, creado) VALUES ('pendiente@inicial', 'Cuenta importada', 'usuario', 'activo', ?)", [ahora])).id;
  }
  const u = uid;
  for (const tabla of ['meses', 'movimientos', 'salarios', 'ahorros', 'fondos', 'deudas', 'ingresos', 'gastos_fijos']) {
    if (await t.uno(`SELECT 1 x FROM ${tabla} WHERE user_id = ? LIMIT 1`, [u])) throw new Error(`La cuenta ya tiene datos en "${tabla}". Para no duplicar, no se importó nada.`);
  }
  for (const tabla of ['categorias', 'cuentas', 'rubros', 'empresas']) await t.correr(`DELETE FROM ${tabla} WHERE user_id = ?`, [u]);

  const categorias = new Map<string, number>();
  const categoria = async (nombre: string): Promise<number | null> => {
    const clave = normalizar(nombre);
    if (!clave) return null;
    if (!categorias.has(clave)) {
      const icono = ICONOS.find(([re]) => re.test(nombre))?.[1] ?? 'etiqueta';
      categorias.set(clave, await insertar(t, 'categorias', u, { nombre, icono, color: categorias.size < 7 ? categorias.size + 1 : 0 }));
      suma('categorías');
    }
    return categorias.get(clave)!;
  };
  const tipos = new Map<number, number | null>();
  for (const x of leer('SELECT * FROM expense_types ORDER BY id')) tipos.set(Number(x.id), await categoria(txt(x.name)));

  const cuentasPorNombre = new Map<string, number>();
  const cuenta = async (d: { nombre: string; tipo: string; institucion: string; ultimos4: string; alias: string; activo: number }): Promise<number> => {
    const clave = normalizar(d.nombre);
    const previa = cuentasPorNombre.get(clave);
    if (previa) return previa;
    const id = await insertar(t, 'cuentas', u, {
      nombre: d.nombre, tipo: d.tipo, institucion: d.institucion, ultimos4: d.ultimos4, alias_wallet: d.alias, alias_norm: normalizar(d.alias || d.nombre),
      color: cuentasPorNombre.size % 7 + 1, activo: d.activo,
    });
    cuentasPorNombre.set(clave, id);
    suma('cuentas y tarjetas');
    return id;
  };
  const tipoCuenta = (x: string) => (/tarjeta|cr[eé]dito/i.test(x) ? 'credito' : /efectivo/i.test(x) ? 'efectivo' : /sinpe/i.test(x) ? 'sinpe' : 'cuenta');
  const metodos = new Map<number, number>();
  for (const x of leer('SELECT * FROM payment_accounts ORDER BY id')) {
    metodos.set(Number(x.id), await cuenta({ nombre: txt(x.name), tipo: tipoCuenta(txt(x.account_type)), institucion: txt(x.bank), ultimos4: '', alias: '', activo: Number(x.is_active) ? 1 : 0 }));
  }
  const financieras = new Map<number, number>();
  for (const x of leer('SELECT * FROM financial_accounts ORDER BY id')) {
    const ultimos4 = /(\d{4})\D*$/.exec(txt(x.ultimos_digitos))?.[1] ?? '';
    financieras.set(Number(x.id), await cuenta({ nombre: txt(x.nombre), tipo: tipoCuenta(txt(x.tipo_cuenta)), institucion: txt(x.institucion), ultimos4, alias: '', activo: Number(x.activa) ? 1 : 0 }));
  }

  const refs = { income: new Map<number, number>(), expense: new Map<number, number>(), saving: new Map<number, number>() };
  for (const x of leer('SELECT * FROM incomes ORDER BY id')) {
    const recurrente = Number(x.is_recurring) === 1;
    const base = mesDe(txt(x.income_date));
    const desde = recurrente && txt(x.recurrence_start) ? mesDe(txt(x.recurrence_start)) : base;
    const hasta = recurrente ? (txt(x.recurrence_end) ? mesDe(txt(x.recurrence_end)) : null) : base;
    if (!(Number(x.amount) > 0)) { suma('ingresos omitidos (monto cero)'); continue; }
    refs.income.set(Number(x.id), await insertar(t, 'ingresos', u, {
      nombre: txt(x.description), fuente: txt(x.source), monto: cent(x.amount), quincena: quin(x.quincena), dia: diaOk(diaDe(txt(x.income_date)), 15), desde, hasta, nota: txt(x.notes),
    }));
    suma('ingresos');
  }
  const catGasto = new Map<number, number | null>();
  for (const x of leer('SELECT * FROM fixed_expenses ORDER BY id')) {
    const categoria_id = tipos.get(Number(x.expense_type_id)) ?? await categoria(txt(x.group_name));
    const ambas = txt(x.quincena) === 'ambas';
    const segundo = ambas ? cent(x.second_amount) : 0;
    const id = await insertar(t, 'gastos_fijos', u, {
      nombre: txt(x.description), categoria_id, monto: cent(x.default_amount) - segundo, quincena: quin(x.quincena), dia: diaOk(x.due_day, 1),
      monto2: segundo, dia2: ambas ? diaOk(x.second_due_day, 30) : 0, activo: Number(x.is_active) ? 1 : 0, nota: txt(x.notes),
    });
    refs.expense.set(Number(x.id), id);
    catGasto.set(id, categoria_id);
    suma('gastos fijos');
  }
  for (const x of leer('SELECT * FROM savings_goals ORDER BY id')) {
    const quincenal = txt(x.frequency) === 'quincenal';
    refs.saving.set(Number(x.id), await insertar(t, 'ahorros', u, {
      nombre: txt(x.name), meta: cent(x.target_amount), inicial: cent(x.initial_amount), cuota: cent(x.periodic_amount), frecuencia: txt(x.frequency) || 'mensual',
      dia1: quincenal ? diaOk(x.first_due_day, 14) : diaOk(x.monthly_due_day, 28), dia2: diaOk(x.second_due_day, 28),
      inicio: txt(x.start_date) || ahora.slice(0, 10), fin: txt(x.finish_date) || txt(x.start_date) || ahora.slice(0, 10), color: 3, activo: Number(x.is_active) ? 1 : 0, nota: txt(x.notes),
    }));
    suma('ahorros');
  }

  const partidas = new Map<number, number>();
  const TIPOS: Record<string, 'ingreso' | 'gasto' | 'ahorro'> = { income: 'ingreso', expense: 'gasto', saving: 'ahorro' };
  for (const plan of leer('SELECT * FROM budget_plans ORDER BY budget_month')) {
    const mes = txt(plan.budget_month);
    await insertar(t, 'meses', u, { mes, cerrado: txt(plan.status) === 'cerrado' ? 1 : 0, nota: txt(plan.notes) });
    suma('meses');
    for (const x of origen.prepare('SELECT * FROM budget_items WHERE budget_id = ? AND enabled = 1 ORDER BY sort_order, id').all(plan.id!) as Fila[]) {
      const tipo = TIPOS[txt(x.item_type)];
      if (!tipo) { suma('partidas omitidas (tipo desconocido)'); continue; }
      const ref_id = refs[txt(x.item_type) as keyof typeof refs].get(Number(x.reference_id)) ?? null;
      partidas.set(Number(x.id), await insertar(t, 'partidas', u, {
        mes, tipo, ref_id, nombre: txt(x.description), categoria_id: tipo !== 'gasto' ? null : (ref_id ? catGasto.get(ref_id) : null) ?? await categoria(txt(x.group_name)),
        planeado: cent(x.planned_amount), quincena: quin(x.quincena), dia: diaOk(x.due_day, quin(x.quincena) === 1 ? 15 : 28),
      }));
      suma('partidas');
    }
  }
  for (const x of leer('SELECT * FROM payments ORDER BY id')) {
    if (!(Number(x.paid_amount) > 0)) { suma('pagos omitidos (monto cero)'); continue; }
    const tipo = txt(x.payment_type) === 'income' ? 'ingreso' : 'gasto';
    const partida_id = partidas.get(Number(x.budget_item_id)) ?? null;
    await insertar(t, 'movimientos', u, {
      tipo, fecha: txt(x.payment_date), mes: txt(x.budget_month), monto: cent(x.paid_amount), monto_crc: cent(x.paid_amount), cuenta_id: metodos.get(Number(x.account_id)) ?? null,
      categoria_id: tipo === 'gasto' ? await categoria(txt(x.group_name)) : null, comercio: txt(x.description), nota: txt(x.notes), origen: partida_id ? 'presupuesto' : 'importado', partida_id, creado: ahora,
    });
    suma('pagos e ingresos registrados');
  }
  for (const x of leer('SELECT * FROM savings_movements ORDER BY id')) {
    const ahorro_id = refs.saving.get(Number(x.goal_id));
    if (!ahorro_id) continue;
    await insertar(t, 'ahorro_movimientos', u, {
      ahorro_id, fecha: txt(x.movement_date), monto: cent(x.amount) * (txt(x.movement_type) === 'retiro' ? -1 : 1), fecha_cuota: txt(x.scheduled_date) || null,
      partida_id: partidas.get(Number(x.budget_item_id)) ?? null, nota: txt(x.notes),
    });
    suma('movimientos de ahorro');
  }

  for (const x of leer('SELECT * FROM stored_funds ORDER BY id')) {
    const fondo_id = await insertar(t, 'fondos', u, { nombre: txt(x.name), lugar: txt(x.location), moneda: mon(x.currency), activo: Number(x.is_active) ? 1 : 0, nota: txt(x.notes) });
    const movs = origen.prepare('SELECT * FROM stored_fund_movements WHERE fund_id = ? ORDER BY movement_date, id').all(x.id!) as Fila[];
    const inicial = cent(x.amount) - movs.reduce((s, m) => s + cent(m.amount), 0);
    if (inicial) await insertar(t, 'fondo_movimientos', u, { fondo_id, fecha: txt(movs[0]?.movement_date) || txt(x.created_at).slice(0, 10), monto: inicial, nota: 'Saldo inicial' });
    for (const m of movs.filter((y) => cent(y.amount))) {
      await insertar(t, 'fondo_movimientos', u, {
        fondo_id, fecha: txt(m.movement_date), monto: cent(m.amount), categoria_id: tipos.get(Number(m.expense_type_id)) ?? null, nota: [txt(m.justification), txt(m.notes)].filter(Boolean).join(' · '),
      });
      suma('movimientos de dinero guardado');
    }
    suma('fondos');
  }

  for (const x of leer("SELECT * FROM loans WHERE loan_type = 'payable' ORDER BY id")) {
    const pagos = origen.prepare('SELECT * FROM loan_payments WHERE loan_id = ? ORDER BY payment_date, id').all(x.id!) as Fila[];
    const saldo = x.official_balance != null ? cent(x.official_balance) : cent(x.initial_amount) - pagos.reduce((s, p) => s + cent(p.principal_amount), 0);
    // Fuera del plan automático: en el sistema original las cuotas van en los gastos fijos o en la planilla.
    const deuda_id = await insertar(t, 'deudas', u, {
      nombre: txt(x.name), acreedor: txt(x.lender), moneda: mon(x.currency), monto_inicial: cent(x.initial_amount), saldo: Math.max(saldo, 0), tasa: Number(x.annual_interest_rate) || 0,
      cuota: cent(x.monthly_payment), dia: diaOk(x.due_day, 1), inicio: txt(x.start_date), en_presupuesto: 0, activo: txt(x.status) === 'activo' ? 1 : 0, nota: txt(x.notes),
    });
    suma('deudas');
    for (const p of pagos) {
      await insertar(t, 'deuda_pagos', u, { deuda_id, fecha: txt(p.payment_date), monto: cent(p.amount), interes: cent(p.interest_amount), capital: cent(p.principal_amount), nota: txt(p.notes) });
      suma('pagos de deuda');
    }
  }

  const empresa_id = await insertar(t, 'empresas', u, { nombre: 'Mi trabajo', sector: 'publica', pension: leer("SELECT 1 x FROM payroll_items WHERE name LIKE '%jupema%'").length ? 'jupema' : 'ccss' });
  const rubros = new Map<number, number>();
  for (const x of leer('SELECT * FROM payroll_items ORDER BY sort_order, id')) {
    rubros.set(Number(x.id), await insertar(t, 'rubros', u, {
      empresa_id,      nombre: txt(x.name), clase: txt(x.item_kind) === 'income' ? 'ingreso' : 'deduccion', calculo: txt(x.calculation_type).startsWith('percentage') ? 'porcentaje' : 'fijo',
      valor: Number(x.value) || 0, de_ley: Number(x.is_law) ? 1 : 0, es_base: Number(x.is_base_salary) ? 1 : 0, orden: Number(x.sort_order) || 100, activo: Number(x.enabled) ? 1 : 0,
    }));
    suma('rubros de planilla');
  }
  const previo = leer("SELECT value_json FROM app_settings WHERE key = 'payroll'")[0];
  if (previo) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const s = JSON.parse(txt(previo.value_json)) as any;
    const ajustes: AjustesPlanilla = {
      adelanto: s.salary_advance_rate ?? 40, aplicar_renta: Boolean(s.apply_income_tax ?? true),
      base_renta: s.income_tax_base_mode === 'legal_deductions' ? 'deducciones_ley' : s.income_tax_base_mode === 'ccss_rate' ? 'tasa_ccss' : 'bruto', tasa_ccss: s.income_tax_ccss_rate ?? 10.67,
      tramos: s.tax_brackets?.[0]?.to && s.tax_brackets[0].to !== 922000
        ? s.tax_brackets.map((b: { from: number; to: number | null; rate: number }) => ({ desde: b.from, hasta: b.to, tasa: b.rate })) : AJUSTES_INICIALES.tramos,
      incentivos: !s.salary_incentives?.length ? AJUSTES_INICIALES.incentivos : s.salary_incentives.map((i: Record<string, unknown>) => ({
        id: i.id, nombre: i.name, activo: Boolean(i.enabled), modo: i.calculation_mode === 'sum' ? 'suma' : 'promedio',
        meses: (i.month_specs as { month: number; year_offset: number }[]).map((m) => ({ mes: m.month, anio: m.year_offset })), incluye: i.included_incentive_ids ?? [],
        rubros_deduccion: ((i.deduction_item_ids ?? []) as number[]).flatMap((id) => rubros.get(id) ?? []), mes_pago: i.system_key === 'salario_escolar' ? 1 : 12,
      })),
    };
    await t.correr('UPDATE empresas SET ajustes = ? WHERE id = ?', [JSON.stringify(ajustes), empresa_id]);
  }
  for (const x of leer('SELECT * FROM salary_records ORDER BY salary_year, salary_month, id')) {
    const originales = JSON.parse(txt(x.components_json) || '[]') as { name: string; kind: string; amount: number; is_law: number; rate?: number }[];
    const componentes: Componente[] = originales.map((k) => ({ nombre: k.name, clase: k.kind === 'income' ? 'ingreso' : 'deduccion', monto: Number(k.amount) || 0, de_ley: Boolean(k.is_law), tasa: k.rate ?? 0 }));
    const neto = cent(Number(x.total_net_salary) || x.net_salary);
    const primera = cent(x.first_quincena_amount);
    await insertar(t, 'salarios', u, {
      empresa_id,      anio: Number(x.salary_year), mes: Number(x.salary_month), fecha_pago: txt(x.pay_date), bruto: cent(x.gross_salary), de_ley: cent(x.legal_total), voluntarias: cent(x.voluntary_total),
      renta: cent(x.income_tax_amount), neto, primera, segunda: neto - primera, componentes: JSON.stringify(componentes), nota: txt(x.notes),
    });
    suma('salarios');
  }

  // Compras históricas de tarjetas: se ven por tarjeta, pero no cuentan en el plan, que ya tenía sus propios pagos.
  const CLASES: Record<string, string> = { GASTO: 'gasto', INGRESO: 'ingreso', PAGO: 'transferencia', TRANSFERENCIA: 'transferencia' };
  const tasas = new Map(leer('SELECT * FROM exchange_rates').map((x) => [txt(x.currency), Number(x.rate_crc)]));
  for (const x of leer("SELECT * FROM financial_movements WHERE estado = 'ACTIVO' ORDER BY id")) {
    const fecha = txt(x.fecha_transaccion).slice(0, 10);
    const moneda = mon(x.moneda);
    const monto = Number(x.monto_centimos);
    await insertar(t, 'movimientos', u, {
      tipo: CLASES[txt(x.clasificacion)]!, fecha, hora: /^\d{2}:\d{2}/.exec(txt(x.hora_transaccion))?.[0] ?? '', mes: mesDe(fecha), monto, moneda,
      monto_crc: moneda === 'CRC' ? monto : Math.round(monto * (tasas.get(moneda) ?? 0)), cuenta_id: financieras.get(Number(x.cuenta_id)) ?? null, comercio: txt(x.comercio_destino) || txt(x.descripcion),
      nota: txt(x.comercio_destino) ? txt(x.descripcion) : '', origen: 'importado', id_externo: txt(x.id_externo) || `cm-${x.id}`, en_presupuesto: 0, creado: ahora,
    });
    suma('compras históricas');
  }
});

// Comprobación: los totales copiados deben ser idénticos a los de origen.
const uno = async (sql: string) => Number((await cliente.execute(sql)).rows[0]![0] ?? 0);
const viejo = (sql: string) => Number(Object.values(leer(sql)[0]!)[0] ?? 0);
const uidFinal = "(SELECT id FROM usuarios WHERE rol = 'usuario' ORDER BY id LIMIT 1)";
const cuadres: [string, number, number][] = [
  ['Gastos pagados', viejo("SELECT CAST(ROUND(SUM(ROUND(paid_amount * 100))) AS INTEGER) FROM payments WHERE payment_type <> 'income' AND paid_amount > 0"), await uno(`SELECT SUM(monto) FROM movimientos WHERE user_id = ${uidFinal} AND tipo = 'gasto' AND en_presupuesto = 1`)],
  ['Ingresos recibidos', viejo("SELECT CAST(ROUND(SUM(ROUND(paid_amount * 100))) AS INTEGER) FROM payments WHERE payment_type = 'income' AND paid_amount > 0"), await uno(`SELECT SUM(monto) FROM movimientos WHERE user_id = ${uidFinal} AND tipo = 'ingreso' AND en_presupuesto = 1`)],
  ['Compras históricas', viejo("SELECT SUM(monto_centimos) FROM financial_movements WHERE estado = 'ACTIVO'"), await uno(`SELECT SUM(monto) FROM movimientos WHERE user_id = ${uidFinal} AND en_presupuesto = 0`)],
  ['Salario neto', viejo('SELECT CAST(SUM(ROUND(total_net_salary * 100)) AS INTEGER) FROM salary_records'), await uno(`SELECT SUM(neto) FROM salarios WHERE user_id = ${uidFinal}`)],
  ['Dinero guardado', viejo('SELECT CAST(SUM(ROUND(amount * 100)) AS INTEGER) FROM stored_funds'), await uno(`SELECT SUM(monto) FROM fondo_movimientos WHERE user_id = ${uidFinal}`)],
  ['Plan de los meses', viejo('SELECT CAST(SUM(ROUND(planned_amount * 100)) AS INTEGER) FROM budget_items WHERE enabled = 1'), await uno(`SELECT SUM(planeado) FROM partidas WHERE user_id = ${uidFinal}`)],
];
console.log('Importado:');
for (const [k, n] of Object.entries(conteo)) console.log(`  ${String(n).padStart(5)}  ${k}`);
console.log('Comprobación contra el original:');
for (const [k, a, b] of cuadres) console.log(`  ${a === b ? 'cuadra   ' : 'DIFERENTE'}  ${k}`);
cliente.close();
if (cuadres.some(([, a, b]) => a !== b)) process.exitCode = 2;
