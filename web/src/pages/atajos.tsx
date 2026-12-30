import { useState } from 'react';
import { Check, Copy, KeyRound, TriangleAlert } from 'lucide-react';
import { usar, usarAccion } from '../api.ts';
import { useQueryClient } from '@tanstack/react-query';
import { hoy } from '../../../shared/fechas.ts';
import { EditorMovimiento } from './movimiento-editor.tsx';
import { avisar } from '../ui/avisos.ts';
import { Acciones, Carga, Confirmar, Encabezado, Formulario, Pestanas, Vacio } from '../ui/base.tsx';

interface Llave { id: number; nombre: string; pista: string; creado: string; ultimo_uso: string | null; usos: number }
interface Recepcion { id: number; creado: string; ok: number; detalle: string; comercio: string; tarjeta: string; monto: string }
function Copiar({ texto, nombre }: { texto: string; nombre: string }) {
  return <div className="copiar"><code>{texto}</code><button type="button" className="icono" aria-label={`Copiar ${nombre}`} onClick={() => navigator.clipboard.writeText(texto).then(() => avisar('Copiado'), () => avisar('No se pudo copiar. Selecciónelo a mano.', 'error'))}><Copy size={17} /></button></div>;
}
const cuando = (f: string) => new Date(f).toLocaleString('es-CR', { dateStyle: 'medium', timeStyle: 'short' });

export default function Atajos() {
  const { data, error } = usar<Llave[]>('/llaves');
  const atajo = usar<{ enlace: string }>('/llaves/atajo').data?.enlace;
  const [aMano, setAMano] = useState(false);
  const recepciones = usar<Recepcion[]>('/llaves/recepciones', true, 5000); // se ve llegar la compra sin recargar
  const cache = useQueryClient();
  const accion = usarAccion();
  const [anotar, setAnotar] = useState<Recepcion | null>(null);
  const [nueva, setNueva] = useState('');
  const [ios, setIos] = useState<'27' | '26'>('27');
  const [borrar, setBorrar] = useState<Llave | null>(null);
  const [probando, setProbando] = useState(false);
  if (!data) return <Carga error={error} />;
  const ultima = recepciones.data?.find((x) => x.ok);
  // Trae el disparador de iOS 27: en versiones anteriores no sirve y se arma a mano.
  const listoParaAgregar = Boolean(atajo) && ios === '27' && !aMano;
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
      <Encabezado titulo="Conectar iPhone" bajada="Al pagar con el iPhone, la compra llega sola y usted la aprueba o la rechaza." />
      <section className="panel"><div className="panel-alto"><h2>Últimas compras recibidas</h2>{ultima ? <span className="estado" data-estado="hecho"><Check size={13} aria-hidden />Conectado</span> : <span className="estado">Sin conectar</span>}</div>
        {!recepciones.data?.length ? <Vacio titulo="Todavía no ha llegado nada">Cree una llave y siga los pasos. Aquí verá cada compra al momento de pagar, y también las que fallen.</Vacio> : (
          <ul className="lista alta">{recepciones.data.map((x) => (
            <li key={x.id}><span className="ficha" data-color={x.ok ? 3 : 5} aria-hidden>{x.ok ? <Check size={16} /> : <TriangleAlert size={16} />}</span>
              <span className="crece"><b>{x.ok ? x.detalle : `No se registró: ${x.comercio || 'compra sin comercio'}`}</b><small>{[cuando(x.creado), x.tarjeta, !x.ok && x.detalle].filter(Boolean).join(', ')}</small></span>
              {!x.ok && <button type="button" className="boton chico" onClick={() => setAnotar(x)}>Anotar a mano</button>}</li>))}</ul>)}
      </section>
          <section className="panel"><h2>Llaves</h2>
            {nueva && <div className="nota-ok"><p><b>Cópiela ahora.</b> Por seguridad no se vuelve a mostrar.</p><Copiar nombre="la llave" texto={nueva} /><div className="acciones"><button type="button" className="boton chico" disabled={probando} onClick={() => void probar(false)}>Probar la llave</button><button type="button" className="boton chico" disabled={probando} onClick={() => void probar(true)}>Simular una compra de ₡100</button></div></div>}
            {data.length === 0 && !nueva && <Vacio titulo="Sin llaves">Cree una por cada iPhone que quiera conectar.</Vacio>}
            <ul className="lista">{data.map((l) => <li key={l.id}><span className="ficha" data-color={1}><KeyRound size={16} aria-hidden /></span><span className="crece"><b>{l.nombre}</b><small>Termina en {l.pista}. {l.ultimo_uso ? `${l.usos} ${l.usos === 1 ? 'compra' : 'compras'}, la última ${cuando(l.ultimo_uso)}` : 'Sin usar todavía'}</small></span><Acciones nombre={l.nombre} borrar={() => setBorrar(l)} /></li>)}</ul>
            <Formulario key={data.length} campos={[{ n: 'nombre', e: 'Nombre de la llave nueva', t: 'texto', max: 60 }]} inicial={{ nombre: data.length ? '' : 'Mi iPhone' }} boton="Crear llave" ocupado={accion.isPending} guardar={(v) => accion.mutate({ ruta: '/llaves', cuerpo: v }, { onSuccess: (r) => setNueva(r.token as string) })} />
          </section>
      <div className="dos">
        <section className="panel guia">
          <h2>Conectar su iPhone</h2>
          {local && <p className="nota-aviso">Esta dirección solo funciona en este equipo. Para probar con el iPhone, abra Caudal con la dirección de este equipo en su Wi-Fi o publíquelo. Está explicado en docs/ATAJOS.md.</p>}
          <Pestanas<'27' | '26'> etiqueta="Versión de iOS" valor={ios} cambiar={setIos} opciones={[['27', 'iOS 27'], ['26', 'iOS 26 o anterior']]} />
          <p className="suave">Su versión está en Ajustes, General, Información. Abra esta página en el mismo iPhone para copiar y pegar, y no la cierre hasta terminar.</p>
          {listoParaAgregar && <>
            <ol>
              <li><b>Cree una llave y cópiela.</b> Está arriba, en el cuadro Llaves. Solo se muestra una vez.</li>
              <li><b>Agregue el atajo.</b> Ya viene armado. <div className="acciones"><a className="boton primario" href={atajo} target="_blank" rel="noreferrer">Agregar el atajo</a></div></li>
              <li><b>Pegue su llave.</b> Abra el atajo en <b>Atajos</b> y toque <b>▶</b>. Cuando le pregunte por la llave, péguela. Si pide permiso para conectarse, escoja <b>Permitir siempre</b>. Arriba, en Últimas compras recibidas, sale “Prueba del atajo”.</li>
              <li><b>Enciéndalo.</b> El iPhone lo recibe apagado y solo usted puede encenderlo. En el primer bloque encienda <b>Automatización</b>, revise sus tarjetas y apague <b>Confirmar antes de ejecutar</b>. En <b>ⓘ</b>, <b>Privacidad</b>, permita que se ejecute con el iPhone bloqueado.</li>
              <li><b>Haga una compra.</b> Pague en una tienda acercando el iPhone. La compra aparece en <b>Wallet</b>, en el menú.</li>
            </ol>
            <button type="button" className="enlace" onClick={() => setAMano(true)}>Prefiero armarlo a mano</button>
          </>}
          {!listoParaAgregar && <ol>
            <li><b>Cree una llave.</b> Está arriba, en el cuadro Llaves. Solo se muestra una vez.</li>
            {ios === '27' ? <>
              <li><b>Cree el atajo.</b> Abra la app <b>Atajos</b> y toque <b>+</b>. En iOS 27 ya no hay que buscar una pestaña de automatizaciones: la automatización va dentro del atajo.</li>
              <li><b>Dígale que arranque al pagar.</b> En el buscador de acciones escriba <b>Automatización</b> o toque esa etiqueta. En Apps toque <b>Cartera</b> (puede decir Wallet) y escoja <b>Cuando acerco una tarjeta de pago o pase</b>. Tiene que quedar como el primer bloque. Déjelo en cualquier tarjeta o toque ahí para escoger las suyas.</li>
            </> : <li><b>Cree la automatización.</b> Abra <b>Atajos</b>, pestaña <b>Automatización</b>, y toque <b>+</b>. Escoja <b>Wallet</b> (en iOS 18 o anterior se llama <b>Transacción</b>), marque sus tarjetas y <b>Ejecutar inmediatamente</b>. Siga y escoja <b>Crear nuevo atajo</b>.</li>}
            <li><b>Agregue el envío.</b> Busque la acción <b>Obtener contenido de URL</b> y agréguela{ios === '27' && ' debajo del primer bloque'}. En URL pegue esta dirección:<Copiar nombre="la dirección" texto={`${origen}/api/v1/transacciones`} /></li>
            <li><b>Ponga su llave.</b> En esa misma acción toque la flecha o <b>Mostrar más</b>. En <b>Método</b> escoja <b>POST</b>. En <b>Encabezados</b> agregue uno:<Copiar nombre="el nombre del encabezado" texto="Authorization" />y en su valor pegue:<Copiar nombre="el valor del encabezado" texto={`Bearer ${nueva || 'SU_LLAVE'}`} />{!nueva && <small>Cree la llave primero para que aquí salga completa.</small>}</li>
            <li><b>Agregue los datos de la compra.</b> En <b>Cuerpo de la solicitud</b> escoja <b>JSON</b> y agregue cuatro campos de tipo <b>Texto</b>, con el nombre en minúscula:
              <table><thead><tr><th>Nombre</th><th>Dato que escoge</th></tr></thead><tbody><tr><td><code>monto</code></td><td>Monto, Cantidad o Importe</td></tr><tr><td><code>comercio</code></td><td>Comercio o Comerciante</td></tr><tr><td><code>tarjeta</code></td><td>Tarjeta o pase</td></tr><tr><td><code>nombre</code></td><td>Nombre</td></tr></tbody></table>
              {ios === '27' ? <>En el valor de cada uno toque <b>Seleccionar variable</b> y después la burbuja azul <b>Transacción</b>, la que sale bajo el primer bloque. Toque otra vez la burbuja y escoja el dato de la tabla.</> : <>En el valor de cada uno escoja la variable <b>Entrada del atajo</b>. Toque la burbuja y escoja el dato de la tabla.</>}</li>
            {ios === '27' && <li><b>Que no pregunte.</b> En el primer bloque encienda <b>Automatización</b> y apague <b>Confirmar antes de ejecutar</b>. Después toque el botón de información <b>ⓘ</b>, <b>Privacidad</b>, y permita que se ejecute con el iPhone bloqueado.</li>}
            <li><b>Compruebe la conexión.</b> Toque <b>▶</b> para ejecutarlo una vez y, si pide permiso para conectarse, escoja <b>Permitir siempre</b>. Arriba, en Últimas compras recibidas, sale “Prueba del atajo”.</li>
            <li><b>Haga una compra.</b> Pague en una tienda acercando el iPhone. La compra aparece en <b>Wallet</b>, en el menú.</li>
          </ol>}
          <h3>Si no funciona</h3>
          <ul className="hallazgos">
            <li><b>No sale la prueba:</b> revise que el método sea POST y que el valor del encabezado empiece con Bearer, un espacio y su llave.</li>
            <li><b>Sale la prueba pero no la compra:</b> {ios === '27' ? 'revise que Automatización esté encendida en el primer bloque.' : 'revise que esté en Ejecutar inmediatamente y que la tarjeta esté marcada.'}</li>
            <li><b>Pagó y dice que es una prueba:</b> los campos quedaron vacíos. {ios === '27' ? 'Vuelva a escogerlos desde la burbuja Transacción, no desde Entrada del atajo.' : 'Vuelva a escogerlos desde Entrada del atajo.'}</li>
            <li><b>No sale nunca:</b> las compras en línea y las hechas con la tarjeta física no activan el atajo. Anótelas a mano.</li>
          </ul>
          <p className="suave">Apple puede cambiar alguna palabra según el idioma del teléfono. Guíese por el orden de los pasos.</p>
        </section>
        <div className="pila">
          <section className="panel"><h2>Qué pasa con cada compra</h2><ul className="hallazgos"><li>Caudal busca la tarjeta por el nombre que manda Wallet o por sus últimos 4 dígitos. Si no la reconoce, la compra igual llega y usted dice cuál es.</li><li>Queda en <b>Wallet</b>, en el menú. No cuenta en nada hasta que usted la apruebe.</li><li>Al aprobarla escoge el presupuesto y la línea, si es un gasto extra o si no va en ninguno.</li><li>Si ya conoce el comercio, al escoger un presupuesto le propone la línea.</li><li>Si llega marcada como rechazada por el banco, no se registra. Solo se anota arriba, en Últimas compras recibidas.</li><li>Dos compras iguales en menos de dos minutos se toman como repetidas.</li></ul></section>
        </div>
      </div>
      {anotar && <EditorMovimiento inicial={{ comercio: anotar.comercio, nota: anotar.monto && `Wallet envió: ${anotar.monto}`, fecha: hoy(new Date(anotar.creado)) }} cerrar={() => setAnotar(null)} />}
      {borrar && <Confirmar titulo="Borrar llave" boton="Borrar llave" cerrar={() => setBorrar(null)} ocupado={accion.isPending} aceptar={() => accion.mutate({ ruta: `/llaves/${borrar.id}`, metodo: 'DELETE', listo: 'Llave borrada' }, { onSuccess: () => { setNueva(''); setBorrar(null); } })}><p>“{borrar.nombre}” dejará de registrar compras de inmediato.</p></Confirmar>}
    </>
  );
}
