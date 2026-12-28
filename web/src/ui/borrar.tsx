import { useState, type ReactNode } from 'react';
import { usarAccion } from '../api.ts';
import { Confirmar } from './base.tsx';

/** Todo lo que se borra pasa por aquí: se dice qué se va y se pide confirmar.
 *  Con `aplicar`, ofrece llevar el borrado también a los presupuestos ya creados. */
export function Borrar({ que, ruta, listo, boton = 'Borrar', aplicar, cerrar, despues, children }: { que: string; ruta: string; listo: string; boton?: string; aplicar?: string; cerrar: () => void; despues?: () => void; children: ReactNode }) {
  const accion = usarAccion();
  const [tambien, setTambien] = useState(false);
  return (
    <Confirmar titulo={`${boton} ${que}`} boton={boton} cerrar={cerrar} ocupado={accion.isPending}
      aceptar={() => accion.mutate({ ruta: `${ruta}${tambien ? '?aplicar=1' : ''}`, metodo: 'DELETE', listo }, { onSettled: cerrar, onSuccess: despues })}>
      <p>{children}</p>
      {aplicar && <label className="interruptor"><input type="checkbox" checked={tambien} onChange={(e) => setTambien(e.target.checked)} /><span><b>{aplicar}</b><small>Solo donde todavía no tiene nada pagado o recibido. Los meses cerrados no cambian.</small></span></label>}
    </Confirmar>
  );
}
