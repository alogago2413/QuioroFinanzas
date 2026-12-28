import type { Consultas } from './db.ts';
import { insertar } from './crud.ts';

const CATEGORIAS: [string, string, number][] = [
  ['Casa', 'casa', 1], ['Recibos', 'recibo', 6], ['Supermercado', 'carrito', 3], ['Transporte', 'carro', 2],
  ['Comer fuera', 'cubiertos', 5], ['Salud', 'salud', 7], ['Educación', 'libro', 4], ['Entretenimiento', 'boleto', 7],
  ['Compras', 'bolsa', 2], ['Suscripciones', 'repetir', 6], ['Otros', 'etiqueta', 0],
];

/** Cada persona arma Caudal a su gusto: empieza en blanco, solo con lo que el sistema necesita para funcionar. */
export async function sembrarUsuario(q: Consultas, uid: number): Promise<void> {
  if (await q.uno('SELECT 1 x FROM cuentas WHERE user_id = ? LIMIT 1', [uid])) return;
  await insertar(q, 'cuentas', uid, { nombre: 'Efectivo', tipo: 'efectivo', color: 3 });
  await insertar(q, 'rubros', uid, { nombre: 'Salario base', clase: 'ingreso', calculo: 'fijo', valor: 0, es_base: 1, orden: 1 });
}
/** Punto de partida opcional: solo se agrega si la persona lo pide, y no repite lo que ya tiene. */
export async function sugerirCategorias(q: Consultas, uid: number): Promise<number> {
  const tiene = new Set((await q.todos<{ nombre: string }>('SELECT nombre FROM categorias WHERE user_id = ?', [uid])).map((c) => c.nombre.toLowerCase()));
  const faltan = CATEGORIAS.filter(([nombre]) => !tiene.has(nombre.toLowerCase()));
  for (const [nombre, icono, color] of faltan) await insertar(q, 'categorias', uid, { nombre, icono, color });
  return faltan.length;
}
export async function sugerirDeducciones(q: Consultas, uid: number): Promise<number> {
  const tiene = new Set((await q.todos<{ nombre: string }>('SELECT nombre FROM rubros WHERE user_id = ?', [uid])).map((r) => r.nombre));
  const faltan = ([['CCSS Enfermedad y Maternidad', 5.5, 10], ['CCSS Invalidez, Vejez y Muerte', 4.33, 20], ['Banco Popular', 1, 30]] as const).filter(([nombre]) => !tiene.has(nombre));
  for (const [nombre, valor, orden] of faltan) await insertar(q, 'rubros', uid, { nombre, clase: 'deduccion', calculo: 'porcentaje', valor, de_ley: 1, orden });
  return faltan.length;
}
