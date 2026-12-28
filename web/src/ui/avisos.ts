import { useSyncExternalStore } from 'react';
export interface Aviso { id: number; texto: string; tono: 'ok' | 'error' }
let lista: Aviso[] = [];
let n = 0;
const oyentes = new Set<() => void>();
const cambiar = (x: Aviso[]) => { lista = x; oyentes.forEach((f) => f()); };
export function avisar(texto: string, tono: Aviso['tono'] = 'ok') {
  const id = ++n;
  cambiar([...lista.slice(-2), { id, texto, tono }]);
  setTimeout(() => cambiar(lista.filter((a) => a.id !== id)), tono === 'error' ? 7000 : 3500);
}
export const usarAvisos = () => useSyncExternalStore((f) => { oyentes.add(f); return () => oyentes.delete(f); }, () => lista);
