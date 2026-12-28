export type Sector = 'publica' | 'privada';
export type Pension = 'jupema' | 'ccss';
interface Trabajo { nombre: string; sector: Sector; pension: Pension; alias: string[] }
/** Lugares de trabajo que Caudal reconoce, con el régimen de pensión más usual. Cada persona lo puede cambiar. */
export const TRABAJOS: Trabajo[] = [
  { nombre: 'Universidad de Costa Rica (UCR)', sector: 'publica', pension: 'jupema', alias: ['ucr', 'universidaddecostarica'] },
  { nombre: 'Universidad Nacional (UNA)', sector: 'publica', pension: 'jupema', alias: ['una', 'universidadnacional'] },
  { nombre: 'Universidad Técnica Nacional (UTN)', sector: 'publica', pension: 'jupema', alias: ['utn', 'universidadtecnicanacional'] },
  { nombre: 'Universidad Estatal a Distancia (UNED)', sector: 'publica', pension: 'jupema', alias: ['uned', 'universidadestataladistancia'] },
  { nombre: 'Instituto Tecnológico de Costa Rica (TEC)', sector: 'publica', pension: 'jupema', alias: ['tec', 'itcr', 'tecnologicodecostarica', 'institutotecnologicodecostarica'] },
  { nombre: 'Ministerio de Educación Pública (MEP)', sector: 'publica', pension: 'jupema', alias: ['mep', 'ministeriodeeducacionpublica'] },
  { nombre: 'Caja Costarricense de Seguro Social (CCSS)', sector: 'publica', pension: 'ccss', alias: ['ccss', 'caja', 'cajacostarricensedesegurosocial', 'cajacostarricensedelsegurosocial'] },
  { nombre: 'Fundación UCR', sector: 'privada', pension: 'ccss', alias: ['fundacionucr', 'fundevi'] },
];
export const UCR = TRABAJOS[0]!.nombre;
export const PENSIONES: Record<Pension, string> = { jupema: 'JUPEMA', ccss: 'CCSS (IVM)' };

/** Texto para comparar: sin mayúsculas, tildes, espacios ni signos. */
export const simple = (t: string) => t.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
/** El lugar conocido al que se refiere el texto, sin importar mayúsculas, tildes ni espacios. */
export const trabajoConocido = (texto: string) => TRABAJOS.find((t) => simple(t.nombre) === simple(texto) || t.alias.includes(simple(texto)));

export interface Rebajo { nombre: string; calculo: 'porcentaje' | 'fijo'; valor: number; orden: number }
const pct = (nombre: string, valor: number, orden: number): Rebajo => ({ nombre, calculo: 'porcentaje', valor, orden });
/** Lo que paga toda persona asalariada, sin importar su pensión. */
const COMUNES = [pct('CCSS Enfermedad y Maternidad', 5.5, 10), pct('Banco Popular', 1, 30)];
/** Lo propio de cada régimen. JUPEMA: Capitalización Colectiva, 8 %. CCSS: IVM, 4,33 % del 2026 al 2028. */
export const REBAJOS_PENSION: Record<Pension, Rebajo[]> = {
  jupema: [pct('JUPEMA', 8, 20), { nombre: 'Póliza Vida Magisterio', calculo: 'fijo', valor: 19970, orden: 40 }],
  ccss: [pct('CCSS Invalidez, Vejez y Muerte', 4.33, 20)],
};
/** Solo se rebaja en la UCR. */
const JUNTA_UCR = pct('Junta UCR', 2.5, 35);
/** Los rebajos de ley con los que empieza una empresa. Todos se pueden corregir o quitar. */
export const rebajosDe = (nombre: string, pension: Pension): Rebajo[] => [...COMUNES, ...REBAJOS_PENSION[pension], ...(nombre === UCR ? [JUNTA_UCR] : [])];
