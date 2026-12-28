import { useState } from 'react';
import { Check, Copy, KeyRound, Trash2, TriangleAlert } from 'lucide-react';
import { usar, usarAccion } from '../api.ts';
import { useQueryClient } from '@tanstack/react-query';
import { hoy } from '../../../shared/fechas.ts';
import { EditorMovimiento } from './movimiento-editor.tsx';
import { avisar } from '../ui/avisos.ts';
import { Carga, Confirmar, Encabezado, Formulario, Vacio } from '../ui/base.tsx';

interface Llave { id: number; nombre: string; pista: string; creado: string; ultimo_uso: string | null; usos: number }
interface Recepcion { id: number; creado: string; ok: number; detalle: string; comercio: string; tarjeta: string; monto: string }
function Copiar({ texto, nombre }: { texto: string; nombre: string }) {
  return <div className="copiar"><code>{texto}</code><button type="button" className="icono" aria-label={`Copiar ${nombre}`} onClick={() => navigator.clipboard.writeText(texto).then(() => avisar('Copiado'), () => avisar('No se pudo copiar. Selecciónelo a mano.', 'error'))}><Copy size={17} /></button></div>;
}
const cuando = (f: string) => new Date(f).toLocaleString('es-CR', { dateStyle: 'medium', timeStyle: 'short' });

export default function Atajos() {
  const { data, error } = usar<Llave[]>('/llaves');
  const recepciones = usar<Recepcion[]>('/llaves/recepciones', true, 5000); // se ve llegar la compra sin recargar
  const cache = useQueryClient();
  const accion = usarAccion();
  const [anotar, setAnotar] = useState<Recepcion | null>(null);
  const [nueva, setNueva] = useState('');
  const [borrar, setBorrar] = useState<Llave | null>(null);
  const [probando, setProbando] = useState(false);
  if (!data) return <Carga error={error} />;
  const ultima = recepciones.data?.find((x) => x.ok);
  const origen = window.location.origin;
  const local = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  /** Llama a la misma dirección que usa el iPhone. Con `compra` deja un movimiento de prueba. */
  const probar = async (compra: boolean) => {
    setProbando(true);
    const headers = { authorization: `Bearer ${nueva}`, 'content-type': 'application/json' };
    const r = await (compra ? fetch('/api/v1/transacciones', { method: 'POST', headers, body: JSON.stringify({ monto: '₡100,00', comercio: 'Compra de prueba' }) }) : fetch('/api/v1/prueba', { headers })).then((x) => x.json() as Promise<{ mensaje?: string; error?: string }>).catch(() => ({ error: 'Sin conexión' } as { mensaje?: string; error?: string }));
    avisar(r.mensaje ?? r.error ?? '', r.mensaje ? 'ok' : 'error');
    setProbando(false);
    void cache.invalidateQueries();
  };
  return (
    <>
      <Encabezado titulo="Apple Wallet" bajada="Al pagar con el iPhone, la compra llega sola y usted la aprueba o la rechaza." />
      <section className="panel"><div className="panel-alto"><h2>Últimas compras recibidas</h2>{ultima ? <span className="estado" data-estado="hecho"><Check size={13} aria-hidden />Conectado</span> : <span className="estado">Sin conectar</span>}</div>
        {!recepciones.data?.length ? <Vacio titulo="Todavía no ha llegado nada">Cree una llave y siga los pasos. Aquí verá cada compra al momento de pagar, y también las que fallen.</Vacio> : (
          <ul className="lista alta">{recepciones.data.map((x) => (
            <li key={x.id}><span className="ficha" data-color={x.ok ? 3 : 5} aria-hidden>{x.ok ? <Check size={16} /> : <TriangleAlert size={16} />}</span>
              <span className="crece"><b>{x.ok ? x.detalle : `No se registró: ${x.comercio || 'compra sin comercio'}`}</b><small>{[cuando(x.creado), x.tarjeta, !x.ok && x.detalle].filter(Boolean).join(', ')}</small></span>
              {!x.ok && <button type="button" className="boton chico" onClick={() => setAnotar(x)}>Anotar a mano</button>}</li>))}</ul>)}
      </section>
      <div className="dos">
        <section className="panel guia">
          <h2>Crear la automatización</h2>
          {local && <p className="nota-aviso">Esta dirección solo funciona en este equipo. Para probar con el iPhone, abra Caudal con la dirección de este equipo en su Wi-Fi o publíquelo. Está explicado en docs/ATAJOS.md.</p>}
          <ol>
            <li><b>Cree una llave</b> en esta página y cópiela.</li>
            <li>En el iPhone abra <b>Atajos</b>, pestaña <b>Automatización</b>, y agregue una de tipo <b>Transacción</b>. Elija sus tarjetas y que se ejecute sin preguntar.</li>
            <li>Agregue la acción <b>Obtener contenido de URL</b> con esta dirección:<Copiar nombre="la dirección" texto={`${origen}/api/v1/transacciones`} /></li>
            <li>Cambie el método a <b>POST</b> y agregue el encabezado <b>Authorization</b> con este valor:<Copiar nombre="el encabezado" texto={`Bearer ${nueva || 'SU_LLAVE'}`} /></li>
            <li>En el cuerpo elija <b>JSON</b> y agregue tres campos de texto. En cada uno use la variable <b>Entrada del atajo</b> y escoja el dato:
              <table><thead><tr><th>Campo</th><th>Dato de la transacción</th></tr></thead><tbody><tr><td><code>monto</code></td><td>Importe</td></tr><tr><td><code>comercio</code></td><td>Comercio</td></tr><tr><td><code>tarjeta</code></td><td>Tarjeta o pase</td></tr></tbody></table></li>
            <li>Opcional: muestre una notificación con <code>mensaje</code>, que viene en la respuesta.</li>
          </ol>
          <p className="suave">Los nombres exactos pueden variar según su versión de iOS. Solo se registran los pagos hechos con Apple Pay; las compras con la tarjeta física se anotan a mano.</p>
        </section>
        <div className="pila">
          <section className="panel"><h2>Llaves</h2>
            {nueva && <div className="nota-ok"><p><b>Cópiela ahora.</b> Por seguridad no se vuelve a mostrar.</p><Copiar nombre="la llave" texto={nueva} /><div className="acciones"><button type="button" className="boton chico" disabled={probando} onClick={() => void probar(false)}>Probar la llave</button><button type="button" className="boton chico" disabled={probando} onClick={() => void probar(true)}>Simular una compra de ₡100</button></div></div>}
            {data.length === 0 && !nueva && <Vacio titulo="Sin llaves">Cree una por cada iPhone que quiera conectar.</Vacio>}
            <ul className="lista">{data.map((l) => <li key={l.id}><span className="ficha" data-color={1}><KeyRound size={16} aria-hidden /></span><span className="crece"><b>{l.nombre}</b><small>Termina en {l.pista}. {l.ultimo_uso ? `${l.usos} ${l.usos === 1 ? 'compra' : 'compras'}, la última ${cuando(l.ultimo_uso)}` : 'Sin usar todavía'}</small></span><button type="button" className="icono" aria-label={`Borrar ${l.nombre}`} onClick={() => setBorrar(l)}><Trash2 size={16} /></button></li>)}</ul>
            <Formulario key={data.length} campos={[{ n: 'nombre', e: 'Nombre de la llave nueva', t: 'texto', max: 60 }]} inicial={{ nombre: data.length ? '' : 'Mi iPhone' }} boton="Crear llave" ocupado={accion.isPending} guardar={(v) => accion.mutate({ ruta: '/llaves', cuerpo: v }, { onSuccess: (r) => setNueva(r.token as string) })} />
          </section>
          <section className="panel"><h2>Qué pasa con cada compra</h2><ul className="hallazgos"><li>Va a la tarjeta con el mismo nombre que en Wallet. Si no existe, se crea.</li><li>Queda en Movimientos, en <b>Por aprobar</b>. No cuenta en nada hasta que usted la apruebe.</li><li>Al aprobarla escoge el presupuesto y la línea, si es un gasto extra o si no va en ninguno.</li><li>Si ya conoce el comercio, le sugiere el mismo lugar.</li><li>Dos compras iguales en menos de dos minutos se toman como repetidas.</li></ul></section>
        </div>
      </div>
      {anotar && <EditorMovimiento inicial={{ comercio: anotar.comercio, nota: anotar.monto && `Wallet envió: ${anotar.monto}`, fecha: hoy(new Date(anotar.creado)) }} cerrar={() => setAnotar(null)} />}
      {borrar && <Confirmar titulo="Borrar llave" boton="Borrar llave" cerrar={() => setBorrar(null)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/llaves/${borrar.id}`, metodo: 'DELETE', listo: 'Llave borrada' }, { onSuccess: () => { setNueva(''); setBorrar(null); } })}><p>“{borrar.nombre}” dejará de registrar compras de inmediato.</p></Confirmar>}
    </>
  );
}
