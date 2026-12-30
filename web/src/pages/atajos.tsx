import { useState } from 'react';
import { Check, KeyRound, TriangleAlert } from 'lucide-react';
import { usar, usarAccion } from '../api.ts';
import { useQueryClient } from '@tanstack/react-query';
import { hoy } from '../../../shared/fechas.ts';
import { EditorMovimiento } from './movimiento-editor.tsx';
import { avisar } from '../ui/avisos.ts';
import { Acciones, Carga, Confirmar, Encabezado, Formulario, Vacio } from '../ui/base.tsx';
import { Copiar, GuiaIphone, type Recepcion } from './iphone-guia.tsx';

interface Llave { id: number; nombre: string; pista: string; creado: string; ultimo_uso: string | null; usos: number }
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
  /** Llama a la misma dirección que usa el iPhone. Con `compra` deja un movimiento de prueba. */
  const probar = async (compra: boolean) => {
    setProbando(true);
    const headers = { authorization: `Bearer ${nueva}`, 'content-type': 'application/json' };
    const r = await (compra ? fetch('/api/v1/transacciones', { method: 'POST', headers, body: JSON.stringify({ monto: '₡100,00', comercio: 'Compra de prueba' }) }) : fetch('/api/v1/prueba', { headers })).then((x) => x.json() as Promise<{ mensaje?: string; error?: string }>).catch(() => ({ error: 'Sin conexión' } as { mensaje?: string; error?: string }));
    avisar(r.mensaje ?? r.error ?? '', r.mensaje ? 'ok' : 'error');
    setProbando(false);
    void cache.invalidateQueries();
  };
  const guia = <GuiaIphone nueva={nueva} ponerNueva={setNueva} recepciones={recepciones.data ?? []} />;
  const recibidas = (
    <section className="panel"><div className="panel-alto"><h2>Últimas compras recibidas</h2>{ultima ? <span className="estado" data-estado="hecho"><Check size={13} aria-hidden />Conectado</span> : <span className="estado">Sin conectar</span>}</div>
      {!recepciones.data?.length ? <Vacio titulo="Todavía no ha llegado nada">Aquí verá cada compra al momento de pagar, y también las que fallen.</Vacio> : (
        <ul className="lista alta">{recepciones.data.map((x) => (
          <li key={x.id}><span className="ficha" data-color={x.ok ? 3 : 5} aria-hidden>{x.ok ? <Check size={16} /> : <TriangleAlert size={16} />}</span>
            <span className="crece"><b>{x.ok ? x.detalle : `No se registró: ${x.comercio || 'compra sin comercio'}`}</b><small>{[cuando(x.creado), x.tarjeta, !x.ok && x.detalle].filter(Boolean).join(', ')}</small></span>
            {!x.ok && <button type="button" className="boton chico" onClick={() => setAnotar(x)}>Anotar a mano</button>}</li>))}</ul>)}
    </section>);
  return (
    <>
      <Encabezado titulo="Conectar iPhone" bajada="Al pagar con el iPhone, la compra llega sola y usted la aprueba o la rechaza." />
      {ultima ? <>{recibidas}{guia}</> : <>{guia}{recibidas}</>}
      <section className="panel"><h2>Si algo no funciona</h2><div className="preguntas">
        <details><summary>Toqué ▶ y no llegó nada</summary><p>Vuelva al bloque “Obtener contenido de URL”. Revise que el método diga POST y que la llave empiece con Bearer, un espacio y el resto. Si no está seguro, cree otra llave y péguela de nuevo.</p></details>
        <details><summary>La prueba llegó, pero al pagar no llega la compra</summary><p>En iOS 27, revise que <b>Automatización</b> esté encendida en el primer bloque. En iOS 26 o anterior, que esté marcado <b>Ejecutar inmediatamente</b> y su tarjeta.</p></details>
        <details><summary>Pagué y aquí dice “Prueba del atajo”</summary><p>Los cuatro datos quedaron vacíos. Vuelva a escogerlos: en iOS 27 desde la burbuja <b>Transacción</b>; en iOS 26 o anterior desde <b>Entrada del atajo</b>.</p></details>
        <details><summary>Compré en línea o pasé la tarjeta y no llegó</summary><p>Solo llega sola la compra que se paga acercando el iPhone. Las demás anótelas a mano.</p></details>
        <details><summary>¿Qué pasa con cada compra que llega?</summary><p>Queda en <b>Wallet</b>, en el menú, y no cuenta en nada hasta que usted la apruebe. Al aprobarla escoge el presupuesto y la línea, si es un gasto extra o si no va en ninguno.</p><p>Si Quioro no reconoce la tarjeta, usted le dice cuál es. Si llega marcada como rechazada por el banco, no se registra. Dos compras iguales en menos de dos minutos se toman como repetidas.</p></details></div></section>
      <section className="panel"><h2>Llaves</h2>
        {nueva && <div className="nota-ok"><p><b>Tiene una llave nueva.</b> Por seguridad se muestra solo esta vez.</p><Copiar nombre="la llave" texto={nueva} /><div className="acciones"><button type="button" className="boton chico" disabled={probando} onClick={() => void probar(false)}>Probar la llave</button><button type="button" className="boton chico" disabled={probando} onClick={() => void probar(true)}>Simular una compra de ₡100</button></div></div>}
        {data.length === 0 ? <Vacio titulo="Sin llaves">La primera se crea en el paso 1 del manual. Use una por cada iPhone.</Vacio>
          : <ul className="lista">{data.map((l) => <li key={l.id}><span className="ficha" data-color={1}><KeyRound size={16} aria-hidden /></span><span className="crece"><b>{l.nombre}</b><small>Termina en {l.pista}. {l.ultimo_uso ? `${l.usos} ${l.usos === 1 ? 'compra' : 'compras'}, la última ${cuando(l.ultimo_uso)}` : 'Sin usar todavía'}</small></span><Acciones nombre={l.nombre} borrar={() => setBorrar(l)} /></li>)}</ul>}
        {data.length > 0 && <Formulario key={data.length} campos={[{ n: 'nombre', e: 'Nombre de la llave nueva', t: 'texto', max: 60 }]} inicial={{ nombre: '' }} boton="Crear llave" ocupado={accion.isPending} guardar={(v) => accion.mutate({ ruta: '/llaves', cuerpo: v }, { onSuccess: (r) => setNueva(r.token as string) })} />}
      </section>
      {anotar && <EditorMovimiento inicial={{ comercio: anotar.comercio, nota: anotar.monto && `Wallet envió: ${anotar.monto}`, fecha: hoy(new Date(anotar.creado)) }} cerrar={() => setAnotar(null)} />}
      {borrar && <Confirmar titulo="Borrar llave" boton="Borrar llave" cerrar={() => setBorrar(null)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/llaves/${borrar.id}`, metodo: 'DELETE', listo: 'Llave borrada' }, { onSuccess: () => { setNueva(''); setBorrar(null); } })}><p>“{borrar.nombre}” dejará de registrar compras de inmediato.</p></Confirmar>}
    </>
  );
}
