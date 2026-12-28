import type { Consultas } from './db.ts';

export const normalizar = (texto: string): string =>
  texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** "UBER *TRIP 8842" y "Uber Trip 1190" son el mismo comercio: se quitan los números largos. */
export const claveComercio = (comercio: string): string => normalizar(comercio).replace(/\b\d{3,}\b/g, '').replace(/\s+/g, ' ').trim();

export async function categoriaAprendida(q: Consultas, uid: number, comercio: string): Promise<number | null> {
  const clave = claveComercio(comercio);
  if (!clave) return null;
  return (await q.uno<{ categoria_id: number }>('SELECT categoria_id FROM reglas_comercio WHERE user_id = ? AND comercio_norm = ?', [uid, clave]))?.categoria_id ?? null;
}
export async function aprender(q: Consultas, uid: number, comercio: string, categoriaId: number): Promise<void> {
  const clave = claveComercio(comercio);
  if (!clave) return;
  await q.correr(`INSERT INTO reglas_comercio (user_id, comercio_norm, categoria_id) VALUES (?, ?, ?)
    ON CONFLICT(user_id, comercio_norm) DO UPDATE SET categoria_id = excluded.categoria_id`, [uid, clave, categoriaId]);
}
