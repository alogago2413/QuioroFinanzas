/** Lugares de trabajo que Caudal reconoce. `clave` sirve para darles un trato propio; se guarda `nombre`, que es el que sale en los documentos. */
export const TRABAJOS = [
  { clave: 'ucr', nombre: 'Universidad de Costa Rica (UCR)', alias: ['ucr', 'universidaddecostarica'] },
  { clave: 'fundacion_ucr', nombre: 'Fundación UCR', alias: ['fundacionucr', 'fundevi'] },
  { clave: 'ccss', nombre: 'Caja Costarricense de Seguro Social (CCSS)', alias: ['ccss', 'caja', 'cajacostarricensedesegurosocial', 'cajacostarricensedelsegurosocial'] },
] as const;

/** Texto para comparar: sin mayúsculas, tildes, espacios ni signos. */
export const simple = (t: string) => t.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
/** El lugar conocido al que se refiere el texto, sin importar mayúsculas, tildes ni espacios. */
export const trabajoConocido = (texto: string) => TRABAJOS.find((t) => simple(t.nombre) === simple(texto) || (t.alias as readonly string[]).includes(simple(texto)));
