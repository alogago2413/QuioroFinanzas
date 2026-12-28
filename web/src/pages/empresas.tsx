import { useState } from 'react';
import { Building2 } from 'lucide-react';
import { rebajosDe, PENSIONES, trabajoConocido, TRABAJOS, type Pension, type Sector } from '../../../shared/trabajo.ts';
import { usarAccion } from '../api.ts';
import { avisar } from '../ui/avisos.ts';
import { Borrar } from '../ui/borrar.tsx';
import { Acciones, Dinero, Formulario, Vacio, Ventana, type Valores } from '../ui/base.tsx';

export interface Empresa { id: number; nombre: string; sector: Sector; pension: Pension; puesto: string; activo: number }
export const SECTOR: Record<Sector, string> = { publica: 'Pública', privada: 'Privada' };

const OTRA = 'otra';
const publicas = TRABAJOS.filter((t) => t.sector === 'publica');
/** El nombre que se guarda: la institución escogida o el que escribió la persona. */
const nombreDe = (v: Valores) => String(v.sector === 'publica' && v.institucion !== OTRA ? v.institucion ?? '' : v.nombre);
/** Primero el tipo; con él se sabe qué más preguntar. */
function alCambiar(v: Valores, n: string): Valores {
  if (n === 'sector') {
    const lugar = trabajoConocido(String(v.nombre));
    return { ...v, institucion: v.sector !== 'publica' ? null : lugar?.sector === 'publica' ? lugar.nombre : v.nombre ? OTRA : null };
  }
  if (n === 'institucion') return { ...v, nombre: '', pension: trabajoConocido(String(v.institucion))?.pension ?? 'ccss' };
  return v;
}

export function EditorEmpresa({ e, cerrar }: { e?: Empresa; cerrar: (id?: number) => void }) {
  const accion = usarAccion();
  const lugar = e && trabajoConocido(e.nombre);
  const publica = (v: Valores) => v.sector === 'publica';
  return (
    <Ventana titulo={e ? 'Editar empresa' : 'Agregar empresa'} cerrar={() => cerrar()}>
      <Formulario boton="Guardar" cerrar={() => cerrar()} ocupado={accion.isPending} alCambiar={alCambiar}
        inicial={e ? { ...e, activo: Boolean(e.activo), institucion: e.sector !== 'publica' ? null : lugar?.sector === 'publica' ? lugar.nombre : OTRA } : { nombre: '', institucion: null, sector: null, pension: 'ccss', puesto: '', activo: true }}
        campos={[
          { n: 'sector', e: '¿Qué tipo de empresa es?', t: 'segmento', op: [['publica', 'Pública'], ['privada', 'Privada']], ayuda: (v) => (v.sector ? publica(v) ? 'Tiene aguinaldo y salario escolar.' : 'Tiene aguinaldo. El salario escolar es solo del sector público.' : 'Escoja una para continuar.') },
          { n: 'institucion', e: 'Institución', t: 'lista', si: publica, op: [['', 'Escoja la institución'], [OTRA, 'Otra: no está en la lista'], ...publicas.map((t): [string, string, string] => [t.nombre, t.nombre, t.grupo])] },
          { n: 'nombre', e: 'Nombre de la empresa', t: 'texto', max: 120, si: (v) => v.sector === 'privada' || (publica(v) && v.institucion === OTRA) },
          { n: 'pension', e: 'Con quién cotiza la pensión', t: 'segmento', op: [['ccss', 'CCSS'], ['jupema', 'JUPEMA'], ['judicial', 'Poder Judicial']], si: (v) => publica(v) && Boolean(v.institucion), ayuda: 'Es la más usual en esa institución. Si en su colilla sale otra, cámbiela.' },
          { n: 'puesto', e: 'Puesto', t: 'texto', opcional: true, max: 80, ayuda: 'Sale en la colilla.', si: (v) => Boolean(v.sector) },
          { n: 'activo', e: 'Trabajo aquí actualmente', t: 'si', si: () => Boolean(e) },
        ]}
        extra={(v) => { const pension = v.sector === 'privada' ? 'ccss' : v.pension as Pension; const nombre = nombreDe(v); if (e ? e.pension === pension : !v.sector || (publica(v) && !v.institucion)) return null; return <div className="nota-ok"><b>{e ? 'Se cambiarán los rebajos de pensión.' : 'Empieza con estos rebajos:'}</b> {!e && <>{rebajosDe(publica(v) ? trabajoConocido(nombre)?.nombre ?? '' : '', pension).map((r) => `${r.nombre}${r.calculo === 'porcentaje' ? ` ${r.valor.toLocaleString('es-CR')} %` : ''}`).join(', ')}. </>}Los puede corregir en Ajustes{e && '; las colillas guardadas no cambian'}.</div>; }}
        guardar={(v) => (v.sector ? accion.mutate({ ruta: e ? `/empresas/${e.id}` : '/empresas', metodo: e ? 'PUT' : 'POST', cuerpo: { nombre: nombreDe(v), sector: v.sector, pension: v.pension, puesto: v.puesto, activo: v.activo }, listo: e ? 'Empresa guardada' : 'Empresa agregada' }, { onSuccess: (r) => cerrar((r as { id?: number }).id) }) : avisar('Escoja si la empresa es pública o privada.', 'error'))} />
    </Ventana>
  );
}

/** Las empresas donde trabaja, cada una con lo que le ha pagado en el año. */
export function Empresas({ lista, neto, abrir }: { lista: Empresa[]; neto: (id: number) => number; abrir: (id: number) => void }) {
  const [editar, setEditar] = useState<Empresa | 'nueva' | null>(null);
  const [quitar, setQuitar] = useState<Empresa | null>(null);
  return (
    <>
      {lista.length === 0 ? <section className="panel"><Vacio titulo="¿Dónde trabaja?" accion={<button type="button" className="boton primario" onClick={() => setEditar('nueva')}>Agregar empresa</button>}>Agregue una o varias empresas. Cada una lleva sus rebajos, sus colillas, su aguinaldo y, si es pública, su salario escolar.</Vacio></section>
        : <div className="rejilla">{lista.map((e) => <article key={e.id} className="panel empresa" data-inactivo={!e.activo || undefined}>
          <h2><span className="ficha" data-color={e.sector === 'publica' ? 1 : 5} aria-hidden><Building2 size={18} /></span><span>{e.nombre}</span></h2>
          <p className="etiquetas"><span className="estado" data-estado={e.sector === 'publica' ? 'hecho' : 'pendiente'}>{SECTOR[e.sector]}</span><span className="estado" data-estado="pendiente">Pensión {PENSIONES[e.pension]}</span>{!e.activo && <span className="estado" data-estado="excedido">Ya no trabaja aquí</span>}</p>
          {e.puesto && <p className="suave">{e.puesto}</p>}
          <button type="button" className="empresa-neto sin-estilo" onClick={() => abrir(e.id)}><small>Neto recibido en el año</small><b className="cifra media"><Dinero v={neto(e.id)} /></b><span className="enlace">Ver sus salarios</span></button>
          <Acciones nombre={e.nombre} editar={() => setEditar(e)} borrar={() => setQuitar(e)} />
        </article>)}</div>}
      {editar && <EditorEmpresa e={editar === 'nueva' ? undefined : editar} cerrar={() => setEditar(null)} />}
      {quitar && <Borrar que="empresa" ruta={`/empresas/${quitar.id}`} listo="Empresa borrada" cerrar={() => setQuitar(null)}>Se borrarán “{quitar.nombre}” y sus ajustes. Si ya tiene salarios no se puede borrar: edítela y marque que ya no trabaja ahí.</Borrar>}
    </>
  );
}
