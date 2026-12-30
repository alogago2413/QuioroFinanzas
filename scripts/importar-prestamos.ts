// Trae las cuentas por cobrar del Control Mensual en Python a "Dinero prestado", en la primera cuenta personal de Quioro.
// Uso: npm run importar:prestamos -- "C:\ruta\ControlMensual\data\control_casa.db"
// La base original se abre en solo lectura. Se puede repetir: lo que ya se trajo no se duplica ni se cambia.
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fechaEnMes, hoy, mesDe } from '../shared/fechas.ts';
import { estadoPrestamo, primeraSugerida, revisarCondiciones, type Condiciones, type Forma } from '../shared/prestamos.ts';
import { insertar } from '../server/crud.ts';
import { cliente, db, migrar, transaccion } from '../server/db.ts';

type Fila = Record<string, string | number | null>;
const ruta = process.argv[2];
if (!ruta || !existsSync(ruta)) {
  console.error('Indique la ruta de control_casa.db. Ejemplo: npm run importar:prestamos -- "C:\\ControlMensual\\data\\control_casa.db"');
  process.exit(1);
}
const origen = new DatabaseSync(ruta, { readOnly: true });
const leer = (sql: string) => origen.prepare(sql).all() as Fila[];
const cent = (v: unknown) => Math.round((Number(v) || 0) * 100);
const txt = (v: unknown) => String(v ?? '').trim();
const n = (v: unknown) => Math.trunc(Number(v)) || 0;

await migrar();
const usuario = await db.uno<{ id: number }>("SELECT id FROM usuarios WHERE rol = 'usuario' ORDER BY id LIMIT 1");
if (!usuario) throw new Error('Cree primero su cuenta personal en Quioro.');
const uid = usuario.id;

const personas = leer('SELECT * FROM receivable_people');
const prestamos = leer("SELECT * FROM loans WHERE loan_type = 'receivable' ORDER BY start_date, id");
const abonos = leer("SELECT p.*, c.name medio FROM loan_payments p JOIN loans l ON l.id = p.loan_id LEFT JOIN payment_accounts c ON c.id = p.account_id WHERE l.loan_type = 'receivable' ORDER BY p.payment_date, p.id");
const planes = leer("SELECT p.*, (SELECT MIN(i.due_date) FROM receivable_payment_plan_items i WHERE i.plan_id = p.id) primera FROM receivable_payment_plans p WHERE p.status = 'activo' ORDER BY p.id");

const conteo = { personas: 0, prestamos: 0, abonos: 0, prestado: 0, abonado: 0, saldo: 0, ya_estaban: 0 };
await transaccion(async (t) => {
  const deudores = new Map<unknown, number>();
  for (const p of personas) {
    const previo = await t.uno<{ id: number }>("SELECT id FROM deudores WHERE user_id = ? AND ((cedula <> '' AND cedula = ?) OR nombre = ?)", [uid, txt(p.person_id), txt(p.name)]);
    if (!previo) conteo.personas += 1;
    deudores.set(p.id, previo?.id ?? await insertar(t, 'deudores', uid, {
      nombre: txt(p.name), cedula: txt(p.person_id), correo: txt(p.email).toLowerCase(), telefono: txt(p.phone), direccion: txt(p.address), estado_civil: txt(p.civil_status), ocupacion: txt(p.occupation), nota: txt(p.notes), activo: n(p.is_active) ? 1 : 0,
    }));
  }
  for (const l of prestamos) {
    const externo = `cm:${l.id}`;
    if (await t.uno('SELECT 1 x FROM prestamos WHERE user_id = ? AND id_externo = ?', [uid, externo])) { conteo.ya_estaban += 1; continue; }
    const deudor_id = deudores.get(l.receivable_person_id);
    if (!deudor_id) throw new Error(`El préstamo ${l.id} no tiene persona.`);
    const inicio = txt(l.start_date).slice(0, 10);
    const plan = planes.filter((x) => x.loan_id === l.id).at(-1);
    const quincenal = txt(l.payment_frequency) === 'quincenal';
    const c: Condiciones = { monto: cent(l.initial_amount), tasa: Number(l.annual_interest_rate) || 0, tasa_mora: Number(l.annual_interest_rate) ? Number(l.late_interest_rate) || 0 : 0, inicio, forma: 'libre' as Forma, plan_desde: inicio, primera: '', cuotas: 0, cuota: 0, dia1: 15, dia2: 30, cada: 0 };
    if (plan) Object.assign(c, { forma: 'mensual', plan_desde: txt(plan.start_date), primera: txt(plan.primera) || fechaEnMes(mesDe(txt(plan.start_date)), n(plan.due_day)), cuota: cent(plan.monthly_amount), dia1: n(plan.due_day) });
    else if (n(l.term_months)) { Object.assign(c, { forma: quincenal ? 'quincenal' : 'mensual', cuotas: n(l.term_months) * (quincenal ? 2 : 1), dia1: quincenal ? 15 : n(l.due_day) || 1 }); c.primera = primeraSugerida(c); }
    else if (txt(l.estimated_due_date) > inicio) Object.assign(c, { forma: 'unico', primera: txt(l.estimated_due_date) });
    const suyos = abonos.filter((a) => a.loan_id === l.id).map((a) => ({ id: n(a.id), fecha: txt(a.payment_date).slice(0, 10), monto: cent(a.amount), medio: txt(a.medio).slice(0, 60), nota: txt(a.notes) }));
    const problema = revisarCondiciones(c, suyos);
    if (problema) throw new Error(`Préstamo ${l.id}: ${problema}`);
    const e = estadoPrestamo(c, suyos, hoy());
    const esperado = c.monto - abonos.filter((a) => a.loan_id === l.id).reduce((s, a) => s + cent(a.principal_amount), 0);
    if (!c.tasa && e.saldo !== esperado) throw new Error(`El saldo del préstamo ${l.id} no coincide con el original.`);
    // Los recordatorios quedan apagados: usted decide a quién enviarlos.
    const id = await insertar(t, 'prestamos', uid, { deudor_id, concepto: txt(l.lender) || txt(l.name) || 'Préstamo', moneda: txt(l.currency) || 'CRC', ...c, recordar: 0, activo: txt(l.status) === 'activo' ? 1 : 0, nota: txt(l.notes), id_externo: externo });
    for (const a of suyos) await insertar(t, 'prestamo_abonos', uid, { prestamo_id: id, fecha: a.fecha, monto: a.monto, medio: a.medio, nota: a.nota });
    conteo.prestamos += 1; conteo.abonos += suyos.length; conteo.prestado += c.monto; conteo.abonado += e.abonado; conteo.saldo += e.total;
  }
});
const plata = (v: number) => (v / 100).toFixed(2);
console.table({ ...conteo, prestado: plata(conteo.prestado), abonado: plata(conteo.abonado), saldo: plata(conteo.saldo) });
origen.close();
cliente.close();
