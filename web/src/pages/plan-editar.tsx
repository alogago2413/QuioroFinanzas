import { diaDe, fechaEnMes, hoy, nombreMes } from '../../../shared/fechas.ts';
import type { MovimientoPlan, Partida } from '../../../shared/presupuesto.ts';
import { usar, usarAccion } from '../api.ts';
import { alDividir, camposCuando, LAS_DOS, partes, usarPago } from '../dividir.ts';
import type { Categoria, Cuenta, Movimiento } from '../tipos.ts';
import { Carga, diaMandaQuincena, formasDePago, Formulario, opcionesCategoria, type Valores } from '../ui/base.tsx';
import { FormularioMovimiento } from './movimiento-editor.tsx';

/** El único pago de una línea: se cambia junto con ella. Un gasto con varios pagos o en otra moneda se cambia pago por pago. */
export const pagoUnico = (p: Partida, movs: MovimientoPlan[]): MovimientoPlan | null => (!p.sobre && p.tipo !== 'ahorro' && movs.length === 1 && movs[0]!.moneda === 'CRC' ? movs[0]! : null);
export const conPago = (p: Partida, movs: MovimientoPlan[]) => !p.sobre && p.tipo !== 'ahorro' && (movs.length === 0 || pagoUnico(p, movs) !== null);

const alTeclear = (cerrar: () => void) => (e: React.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); cerrar(); } };
const enfocar = (caja: HTMLDivElement | null) => { if (caja && !caja.contains(document.activeElement)) caja.querySelector<HTMLElement>('input, select')?.focus({ preventScroll: true }); };

/** La línea se edita en su mismo lugar: lo presupuestado y, si ya se pagó, cuánto, cuándo y con qué. Solo cambia ese mes. */
export function EditarLinea({ p, mes, movs, dividida, cerrar }: { p: Partida; mes: string; movs: MovimientoPlan[]; dividida: boolean; cerrar: () => void }) {
  const categorias = usar<Categoria[]>('/categorias');
  const cuentas = usar<Cuenta[]>('/cuentas');
  const accion = usarAccion();
  const pago = usarPago();
  if (!categorias.data || !cuentas.data) return <div className="lin-editar"><Carga error={categorias.error ?? cuentas.error} /></div>;
  const actual = pagoUnico(p, movs);
  const propia = p.tipo !== 'deuda'; // el nombre y la cuota de una deuda salen de la deuda
  const gasto = p.tipo === 'gasto';
  const pagable = conPago(p, movs);
  const siPropia = () => propia;
  const siPagado = (v: Valores) => pagable && !v.sobre && Boolean(v.pagado);
  const cambiar = (antes: Valores, n: string): Valores => {
    const v = gasto ? alDividir('planeado')(antes, n) : diaMandaQuincena(antes, n);
    // Sin un pago anotado, se propone lo mismo que se presupuestó.
    return !actual && ['pagado', 'planeado', 'quincena', 'primera', 'segunda'].includes(n) ? { ...v, real: v.quincena === LAS_DOS ? v.primera : v.planeado } : v;
  };
  return (
    <div className="lin-editar" ref={enfocar} onKeyDown={alTeclear(cerrar)} role="group" aria-label={`Editar ${p.nombre}`}>
      <p className="suave">{propia ? `Cambia solo el presupuesto de ${nombreMes(mes)}.` : `${p.nombre}: el pago de ${nombreMes(mes)}.`}</p>
      <Formulario boton="Guardar" cerrar={cerrar} ocupado={accion.isPending} alCambiar={cambiar}
        inicial={{ ...p, sobre: Boolean(p.sobre), dia2: 30, pagado: Boolean(actual), real: actual?.monto ?? p.planeado, fecha: actual?.fecha ?? (hoy().startsWith(mes) ? hoy() : fechaEnMes(mes, p.dia || diaDe(hoy()))), cuenta_id: actual?.cuenta_id ?? null }}
        campos={[
          { n: 'nombre', e: 'Nombre', t: 'texto', si: siPropia }, { n: 'planeado', e: 'Presupuesto', t: 'monto', media: true, si: siPropia },
          { n: 'categoria_id', e: 'Categoría', t: 'lista', opcional: true, media: true, op: opcionesCategoria(categorias.data, p.categoria_id), si: () => gasto },
          ...(propia ? camposCuando(pago, gasto ? 'gasto' : 'ingreso', pago.forma === 'quincenal' && gasto && !dividida && movs.length === 0) : []),
          { n: 'sobre', e: 'Es un gasto del día a día', t: 'si', ayuda: 'Para lo que va comprando poco a poco, como la gasolina o el súper. Usted pone cuánto quiere gastar al mes y anota cada compra.', si: () => gasto && (p.sobre || movs.length === 0) },
          { n: 'pagado', e: gasto || !propia ? 'Ya lo pagué' : 'Ya lo recibí', t: 'si', si: (v) => pagable && !v.sobre, ayuda: (v) => (actual && !v.pagado ? 'Al guardar se borra el pago y la línea queda pendiente.' : undefined) },
          { n: 'real', e: p.tipo === 'ingreso' ? 'Cuánto recibió' : 'Cuánto pagó', t: 'monto', media: true, si: siPagado },
          { n: 'fecha', e: 'Fecha', t: 'fecha', media: true, si: siPagado },
          { n: 'cuenta_id', e: p.tipo === 'ingreso' ? 'Entró a' : 'Pagado con', t: 'lista', opcional: true, op: formasDePago(cuentas.data, actual?.cuenta_id), si: siPagado },
        ]}
        guardar={(v) => {
          const x = partes(v, 'planeado');
          accion.mutate({ ruta: `/partidas/${p.id}`, metodo: 'PUT', listo: `${String(v.nombre)}: cambios guardados`, cuerpo: {
            nombre: v.nombre, categoria_id: v.categoria_id, sobre: Boolean(v.sobre), planeado: x.monto, quincena: x.quincena, dia: x.dia, segunda: x.monto2 ? { planeado: x.monto2, dia: x.dia2 } : null,
            ...(pagable && !v.sobre ? { pago: v.pagado ? { monto: v.real, fecha: v.fecha, cuenta_id: v.cuenta_id } : null } : {}),
          } }, { onSuccess: cerrar });
        }} />
    </div>
  );
}

/** Una compra o un gasto extra, también en su mismo lugar. Desde aquí se pasa a una línea del presupuesto. */
export function EditarAqui({ id, cerrar }: { id: number; cerrar: () => void }) {
  const { data, error } = usar<{ movimiento: Movimiento }>(`/movimientos/${id}`);
  return <div className="lin-editar" onKeyDown={alTeclear(cerrar)} role="group" aria-label="Editar movimiento">{data ? <FormularioMovimiento mov={data.movimiento} cerrar={cerrar} /> : <Carga error={error} />}</div>;
}
