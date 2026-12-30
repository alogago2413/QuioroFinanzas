import { INSTITUCIONES } from './instituciones.ts';

export type Sector = 'publica' | 'privada';
/** Con quién se cotiza la pensión. */
export const REGIMENES = ['jupema', 'ccss', 'judicial'] as const;
export type Pension = typeof REGIMENES[number];
export const PENSIONES: Record<Pension, string> = { jupema: 'JUPEMA', ccss: 'CCSS (IVM)', judicial: 'Poder Judicial' };
interface Trabajo { nombre: string; sector: Sector; pension: Pension; grupo: string }

/** Texto para comparar: sin mayúsculas, tildes, espacios ni signos. */
export const simple = (t: string) => t.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
export const UCR = 'Universidad de Costa Rica (UCR)';
const FUNDACION_UCR = 'Fundación UCR';
/** Régimen más usual de cada lugar; las demás instituciones cotizan con la CCSS. Cada persona lo puede cambiar. */
const pensionDe = (nombre: string, grupo: string): Pension =>
  nombre === 'Poder Judicial' ? 'judicial' : grupo === 'Universidades públicas' || nombre.endsWith('(MEP)') ? 'jupema' : 'ccss';
/** Lugares de trabajo que Quioro reconoce. */
export const TRABAJOS: Trabajo[] = [
  ...INSTITUCIONES.flatMap(([grupo, nombres]) => nombres.map((nombre): Trabajo => ({ nombre, sector: 'publica', pension: pensionDe(nombre, grupo), grupo }))),
  { nombre: FUNDACION_UCR, sector: 'privada', pension: 'ccss', grupo: '' },
];
const OTROS_NOMBRES: Record<string, string> = { itcr: 'Instituto Tecnológico de Costa Rica (TEC)', caja: 'Caja Costarricense de Seguro Social (CCSS)', cajacostarricensedelsegurosocial: 'Caja Costarricense de Seguro Social (CCSS)', cortesupremadejusticia: 'Poder Judicial', fundevi: FUNDACION_UCR };
const conocidos = new Map(TRABAJOS.flatMap((t) => [t.nombre, t.nombre.replace(/ \(.+\)$/, ''), /\((.+)\)$/.exec(t.nombre)?.[1] ?? t.nombre].map((x) => [simple(x), t] as const)));
/** El lugar conocido al que se refiere el texto (nombre o sigla), sin importar mayúsculas, tildes ni espacios. */
export const trabajoConocido = (texto: string) => conocidos.get(simple(OTROS_NOMBRES[simple(texto)] ?? texto));

export interface Rebajo { nombre: string; calculo: 'porcentaje' | 'fijo'; valor: number; orden: number }
const pct = (nombre: string, valor: number, orden: number): Rebajo => ({ nombre, calculo: 'porcentaje', valor, orden });
/** Lo que paga toda persona asalariada, sin importar su pensión. */
const COMUNES = [pct('CCSS Enfermedad y Maternidad', 5.5, 10), pct('Banco Popular', 1, 30)];
/** Lo propio de cada régimen. JUPEMA: Capitalización Colectiva, 8 %. CCSS: IVM, 4,33 % del 2026 al 2028.
 * Poder Judicial: 13 % al fondo y 0,5 % para administrarlo (Ley 9544). No se paga IVM. */
export const REBAJOS_PENSION: Record<Pension, Rebajo[]> = {
  jupema: [pct('JUPEMA', 8, 20), { nombre: 'Póliza Vida Magisterio', calculo: 'fijo', valor: 19970, orden: 40 }],
  ccss: [pct('CCSS Invalidez, Vejez y Muerte', 4.33, 20)],
  judicial: [pct('Fondo de Pensiones Poder Judicial', 13, 20), pct('Comisión JUNAFO', 0.5, 25)],
};
/** Solo se rebaja en la UCR. */
const JUNTA_UCR = pct('Junta UCR', 2.5, 35);
/** Los rebajos de ley con los que empieza una empresa. Todos se pueden corregir o quitar. */
export const rebajosDe = (nombre: string, pension: Pension): Rebajo[] => [...COMUNES, ...REBAJOS_PENSION[pension], ...(nombre === UCR ? [JUNTA_UCR] : [])];
