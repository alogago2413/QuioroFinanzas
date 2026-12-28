import { createClient } from '@libsql/client';
import { expect, it } from 'vitest';
import { MIGRACIONES } from '../server/esquema.ts';

it('los salarios que ya existían pasan a la empresa indicada en el perfil', async () => {
  const c = createClient({ url: ':memory:' });
  const hasta = MIGRACIONES.findIndex((m) => m.some((s) => String(s).includes('CREATE TABLE empresas')));
  for (const m of MIGRACIONES.slice(0, hasta)) for (const s of m) await c.execute(s);
  for (const i of [1, 2, 3]) await c.execute({ sql: "INSERT INTO usuarios (id, correo, nombre, rol, estado, creado) VALUES (?, ?, 'P', 'usuario', 'activo', '2026-01-01')", args: [i, `p${i}@prueba.test`] });
  const ajustes = JSON.stringify({ adelanto: 45, incentivos: [{ id: 'salario_escolar', activo: true }] });
  await c.batch([
    "INSERT INTO ajustes_usuario (user_id, clave, valor) VALUES (1, 'prestamista', '{\"trabajo\":\"Universidad de Costa Rica (UCR)\"}')",
    { sql: "INSERT INTO ajustes_usuario (user_id, clave, valor) VALUES (1, 'planilla', ?)", args: [ajustes] },
    "INSERT INTO rubros (user_id, nombre, clase, calculo, valor, es_base) VALUES (1, 'Salario base', 'ingreso', 'fijo', 500, 1), (1, 'JUPEMA', 'deduccion', 'porcentaje', 8, 0), (2, 'Salario base', 'ingreso', 'fijo', 0, 1), (3, 'Salario base', 'ingreso', 'fijo', 0, 1), (3, 'CCSS', 'deduccion', 'porcentaje', 5.5, 0)",
    "INSERT INTO salarios (user_id, anio, mes, fecha_pago, bruto, de_ley, voluntarias, neto, primera, segunda, componentes) VALUES (1, 2026, 1, '2026-01-28', 100, 10, 0, 90, 40, 50, '[]')",
    "INSERT INTO partidas (user_id, mes, tipo, nombre, planeado) VALUES (1, '2026-01', 'ingreso', 'Salario I quincena (planilla)', 40), (1, '2026-01', 'ingreso', 'Salario fijo', 40)",
  ], 'write');
  for (const m of MIGRACIONES.slice(hasta)) await c.batch(m, 'write');
  const filas = async (sql: string) => (await c.execute(sql)).rows.map((r) => ({ ...r }));
  const [suya, tercera] = await filas('SELECT * FROM empresas ORDER BY user_id');
  expect(suya).toMatchObject({ user_id: 1, nombre: 'Universidad de Costa Rica (UCR)', sector: 'publica', pension: 'jupema', ajustes });
  await c.execute("UPDATE empresas SET pension = 'judicial' WHERE user_id = 3"); // ya admite el régimen del Poder Judicial
  expect(tercera).toMatchObject({ user_id: 3, nombre: 'Mi trabajo', sector: 'privada', pension: 'ccss', ajustes: '' });
  expect(await filas('SELECT empresa_id FROM salarios')).toEqual([{ empresa_id: suya!.id }]);
  expect(await filas('SELECT user_id, COUNT(*) n FROM rubros GROUP BY 1')).toEqual([{ user_id: 1, n: 2 }, { user_id: 3, n: 2 }]); // quien no la usaba empieza en blanco
  expect(await filas('SELECT nombre FROM partidas WHERE empresa_id IS NOT NULL')).toEqual([{ nombre: 'Salario I quincena (planilla)' }]);
  expect(await filas("SELECT 1 FROM ajustes_usuario WHERE clave = 'planilla'")).toEqual([]);
  c.close();
});
