// Copia la base local a una base vacía en Turso, en una sola operación: o llega completa o no llega nada.
// No modifica la base local. No copia sesiones abiertas ni enlaces temporales.
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { config, RAIZ } from '../server/config.ts';
import { cliente, db, migrar } from '../server/db.ts';
import { MIGRACIONES, TABLAS_USUARIO } from '../server/esquema.ts';

const origen = join(RAIZ, 'data', 'caudal.db');
if (config.baseDatos.startsWith('file:')) { console.error('Falta la dirección de la base en la nube (DATABASE_URL o TURSO_DATABASE_URL).'); process.exit(1); }
if (!existsSync(origen)) { console.error('No existe data/caudal.db.'); process.exit(1); }

const carpeta = mkdtempSync(join(tmpdir(), 'caudal-nube-'));
const copia = join(carpeta, 'copia.db');
const local = new DatabaseSync(origen, { readOnly: true });
local.prepare('VACUUM INTO ?').run(copia);
local.close();
const base = new DatabaseSync(copia);
try {
  const version = Number(base.prepare('SELECT MAX(version) v FROM migraciones').get()!.v ?? 0);
  for (const paso of MIGRACIONES.slice(version)) for (const sql of paso) base.exec(sql);
  await migrar();
  if (await db.uno('SELECT 1 x FROM usuarios LIMIT 1')) throw new Error('La base en la nube ya tiene cuentas. No se copió nada.');

  const tablas = ['usuarios', 'ajustes_sistema', 'tasas', 'auditoria', ...[...TABLAS_USUARIO].reverse(), 'tokens_api'];
  const pasos: { sql: string; args: SQLInputValue[] }[] = [{ sql: 'DELETE FROM ajustes_sistema', args: [] }, { sql: 'DELETE FROM tasas', args: [] }];
  const esperado = new Map<string, number>();
  for (const t of tablas) {
    const columnas = base.prepare(`PRAGMA table_info(${t})`).all().map((c) => String(c.name));
    const filas = base.prepare(`SELECT ${columnas.join(', ')} FROM ${t}`).all() as Record<string, SQLInputValue>[];
    esperado.set(t, filas.length);
    for (let i = 0; i < filas.length; i += 50) {
      const grupo = filas.slice(i, i + 50);
      pasos.push({ sql: `INSERT INTO ${t} (${columnas.join(', ')}) VALUES ${grupo.map(() => `(${columnas.map(() => '?').join(', ')})`).join(', ')}`, args: grupo.flatMap((f) => columnas.map((c) => f[c]!)) });
    }
  }
  await cliente.batch(pasos as Parameters<typeof cliente.batch>[0], 'write');

  let mal = 0;
  for (const [t, n] of esperado) {
    const llego = (await db.uno<{ n: number }>(`SELECT COUNT(*) n FROM ${t}`))!.n;
    if (llego !== n) mal += 1;
    if (n) console.log(`  ${llego === n ? 'completa ' : 'DIFERENTE'}  ${t}: ${llego}`);
  }
  for (const [nombre, sql] of [['movimientos', 'SELECT SUM(monto_crc) s FROM movimientos'], ['presupuesto', 'SELECT SUM(planeado) s FROM partidas'], ['salarios', 'SELECT SUM(neto) s FROM salarios'], ['dinero guardado', 'SELECT SUM(monto) s FROM fondo_movimientos']] as const) {
    const igual = (await db.uno<{ s: number | null }>(sql))!.s === base.prepare(sql).get()!.s;
    if (!igual) mal += 1;
    console.log(`  ${igual ? 'cuadra   ' : 'DIFERENTE'}  total de ${nombre}`);
  }
  if (mal) process.exitCode = 2;
} catch (e) {
  console.error(`No se copió la base: ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  base.close();
  rmSync(carpeta, { recursive: true, force: true });
  cliente.close();
}
