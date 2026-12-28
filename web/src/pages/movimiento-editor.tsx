import { hoy } from '../../../shared/fechas.ts';
import { usar, usarAccion } from '../api.ts';
import { camposDestino, cambioDestino, cuerpoDestino, destinoInicial, usarDestinos } from '../destino.ts';
import type { Categoria, Cuenta, Movimiento, Tasa } from '../tipos.ts';
import { Carga, efectivoDe, formasDePago, Formulario, opcionesMoneda, Ventana } from '../ui/base.tsx';

/** Anotar uno nuevo, en ventana. */
export function EditorMovimiento({ cerrar, inicial }: { cerrar: () => void; inicial?: Partial<Movimiento> }) {
  return <Ventana titulo="Anotar movimiento" cerrar={cerrar}><FormularioMovimiento cerrar={cerrar} inicial={inicial} /></Ventana>;
}
export function FormularioMovimiento({ mov, cerrar, inicial }: { mov?: Movimiento; cerrar: () => void; inicial?: Partial<Movimiento> }) {
  const categorias = usar<Categoria[]>('/categorias');
  const cuentas = usar<Cuenta[]>('/cuentas');
  const destinos = usarDestinos(mov?.en_presupuesto ? mov.mes : null);
  const tasas = usar<Tasa[]>('/tasas');
  const accion = usarAccion();
  if (!categorias.data || !cuentas.data || !destinos.data || !tasas.data) return <Carga error={categorias.error ?? cuentas.error ?? destinos.error ?? tasas.error} />;
  const d = destinos.data;
  const delPlan = mov?.origen === 'presupuesto'; // nació al pagar una línea: su lugar no se cambia aquí
  const base = mov ?? { tipo: 'gasto' as const, fecha: hoy(), hora: '', monto: 0, moneda: 'CRC' as const, cuenta_id: inicial?.tipo === 'transferencia' ? null : efectivoDe(cuentas.data), cuenta_destino_id: null, categoria_id: null, partida_id: null, comercio: '', nota: '', en_presupuesto: 1, ...inicial };
  const cuentasPara = (id?: number | null) => formasDePago(cuentas.data, id);
  return (
      <Formulario
        inicial={{ ...base, ...destinoInicial(d, mov ?? { fecha: base.fecha, tipo: base.tipo, categoria_id: base.categoria_id }), recordar: !mov || Boolean(mov.comercio && !mov.categoria_id) }} boton={mov ? 'Guardar cambios' : 'Anotar'} cerrar={cerrar} ocupado={accion.isPending}
        alCambiar={(v, n) => (n === 'fecha' && !mov && v.fecha ? { ...v, ...destinoInicial(d, { fecha: v.fecha as string, tipo: v.tipo as string, categoria_id: v.categoria_id as number }) } : cambioDestino(d)(v, n))}
        campos={[
          { n: 'tipo', e: 'Tipo', t: 'segmento', op: [['gasto', 'Gasto'], ['ingreso', 'Ingreso'], ['transferencia', 'Transferencia']] },
          { n: 'monto', e: 'Monto', t: 'monto', grande: true },
          { n: 'comercio', e: 'Comercio o descripción', t: 'texto', opcional: true },
          { n: 'cuenta_id', e: 'Pagado con', t: 'lista', opcional: true, media: true, op: cuentasPara(base.cuenta_id), si: (v) => v.tipo === 'gasto' },
          { n: 'cuenta_id', e: 'Entró a', t: 'lista', opcional: true, media: true, op: cuentasPara(base.cuenta_id), si: (v) => v.tipo === 'ingreso' },
          { n: 'cuenta_id', e: 'Sale de', t: 'lista', opcional: true, media: true, op: cuentasPara(base.cuenta_id), si: (v) => v.tipo === 'transferencia' },
          { n: 'cuenta_destino_id', e: 'Entra a', t: 'lista', opcional: true, media: true, op: cuentasPara(base.cuenta_destino_id), si: (v) => v.tipo === 'transferencia' },
          { n: 'moneda', e: 'Moneda', t: 'lista', media: true, si: (v) => v.tipo !== 'transferencia', op: opcionesMoneda(tasas.data, base.moneda) },
          { n: 'fecha', e: 'Fecha', t: 'fecha', media: true }, { n: 'hora', e: 'Hora', t: 'hora', media: true, opcional: true },
          ...camposDestino(d, categorias.data, (v) => v.tipo !== 'transferencia' && !delPlan),
          { n: 'nota', e: 'Nota', t: 'nota', opcional: true },
          { n: 'recordar', e: 'Recordar este comercio', t: 'si', ayuda: 'La próxima compra que llegue de Wallet se sugiere en el mismo lugar.', si: (v) => v.tipo === 'gasto' && Boolean(v.comercio) },
        ]}
        guardar={(v) => {
          const { tipo, fecha, hora, monto, moneda, cuenta_id, cuenta_destino_id, comercio, nota } = v;
          accion.mutate({
            ruta: mov ? `/movimientos/${mov.id}` : '/movimientos', metodo: mov ? 'PUT' : 'POST', listo: mov ? 'Cambios guardados' : 'Movimiento anotado',
            cuerpo: { tipo, fecha, hora, monto, moneda, cuenta_id, cuenta_destino_id, comercio, nota, ...(delPlan ? { presupuesto: mov.mes, en_presupuesto: Boolean(mov.en_presupuesto), partida_id: mov.partida_id, categoria_id: mov.categoria_id } : v.tipo === 'transferencia' ? { en_presupuesto: false } : cuerpoDestino(v)), recordar: Boolean(v.recordar && v.tipo === 'gasto') },
          }, { onSuccess: cerrar });
        }}
      />
  );
}
