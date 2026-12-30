import { useState, type ReactNode } from 'react';
import { Check, ChevronLeft, ChevronRight, CreditCard, Globe, Info, Play, Plus, Search, Smartphone } from 'lucide-react';
import { usarAccion } from '../api.ts';
import { avisar } from '../ui/avisos.ts';
import { Pestanas } from '../ui/base.tsx';

type Ios = '27' | '26';
export interface Recepcion { id: number; creado: string; ok: number; detalle: string; comercio: string; tarjeta: string; monto: string }
interface Paso { titulo: string; dibujo?: ReactNode; cuerpo: ReactNode; ojo?: ReactNode; sigue?: string }

/** Lo que se copia: el botón es grande y dice qué lleva, para no pegar una cosa en el lugar de otra. */
export function Copiar({ texto, nombre }: { texto: string; nombre: string }) {
  const [listo, setListo] = useState(false);
  const copiar = () => navigator.clipboard.writeText(texto).then(() => { setListo(true); setTimeout(() => setListo(false), 2500); }, () => avisar('No se pudo copiar. Selecciónelo a mano.', 'error'));
  return <div className="copiar-paso"><code>{texto}</code><button type="button" className="boton primario" data-listo={listo || undefined} onClick={() => void copiar()}>{listo ? <><Check size={17} aria-hidden />Copiado</> : `Copiar ${nombre}`}</button></div>;
}

/* Dibujos: una pantalla sencilla del teléfono, con lo que hay que tocar marcado. */
const Telefono = ({ que, children }: { que: string; children: ReactNode }) => <div className="tel" role="img" aria-label={que}><div className="tel-pantalla" aria-hidden><i className="tel-isla" />{children}</div></div>;
const Barra = ({ titulo, boton, toque }: { titulo: string; boton?: ReactNode; toque?: boolean }) => <div className="tel-barra"><b>{titulo}</b>{boton && <span className="tel-redondo" data-toque={toque || undefined}>{boton}</span>}</div>;
const Buscar = ({ texto }: { texto: string }) => <div className="tel-buscar" data-toque><Search size={13} /><span>{texto}</span></div>;
const Bloque = ({ icono, color, titulo, children }: { icono: ReactNode; color: number; titulo: string; children?: ReactNode }) => <div className="tel-bloque"><p><span className="tel-icono" data-color={color}>{icono}</span><b>{titulo}</b></p>{children}</div>;
const Fila = ({ a, b, toque }: { a: ReactNode; b?: ReactNode; toque?: boolean }) => <div className="tel-fila" data-toque={toque || undefined}><span>{a}</span>{b !== undefined && <span className="tel-valor">{b}</span>}</div>;
const Llave = ({ si }: { si: boolean }) => <i className="tel-llave" data-si={si || undefined} />;
const Cartera = ({ children }: { children?: ReactNode }) => <Bloque icono={<CreditCard size={13} />} color={3} titulo="Cuando acerco una tarjeta">{children}</Bloque>;
const Web = ({ children }: { children?: ReactNode }) => <Bloque icono={<Globe size={13} />} color={1} titulo="Obtener contenido de URL">{children}</Bloque>;
const Burbuja = ({ children }: { children: ReactNode }) => <em className="tel-burbuja">{children}</em>;

const DATOS = [['monto', 'Monto', 'o Cantidad, o Importe'], ['comercio', 'Comercio', 'o Comerciante'], ['tarjeta', 'Tarjeta o pase', ''], ['nombre', 'Nombre', '']] as const;

const guardado = () => { try { return Number(localStorage.getItem('quioro-iphone-paso')) || 0; } catch { return 0; } };
const guardar = (n: number) => { try { localStorage.setItem('quioro-iphone-paso', String(n)); } catch { /* sin almacenamiento, solo se pierde el lugar */ } };

/** El manual para conectar el iPhone: un paso a la vez, con dibujo. Recuerda en cuál iba al volver de la app Atajos. */
export function GuiaIphone({ nueva, ponerNueva, recepciones }: { nueva: string; ponerNueva: (t: string) => void; recepciones: Recepcion[] }) {
  const accion = usarAccion();
  const [ios, setIos] = useState<Ios>('27');
  const [n, setN] = useState(guardado);
  const local = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const ir = (x: number) => { setN(x); guardar(x); requestAnimationFrame(() => document.getElementById('guia-iphone')?.scrollIntoView({ block: 'start' })); };
  const reciente = recepciones.find((r) => r.ok && Date.now() - Date.parse(r.creado) < 15 * 60_000);
  const es27 = ios === '27';
  const variable = es27 ? 'Transacción' : 'Entrada del atajo';

  const pasos: Paso[] = [
    { titulo: 'Cree su llave', cuerpo: <>
      <p>La llave es como una contraseña que solo usa su iPhone. Así Quioro sabe que la compra es suya.</p>
      {nueva ? <div className="nota-ok"><p><b>Su llave está lista.</b> No tiene que copiarla todavía: se la damos en el paso donde se pega.</p></div>
        : <button type="button" className="boton primario grande" disabled={accion.isPending} onClick={() => accion.mutate({ ruta: '/llaves', cuerpo: { nombre: 'Mi iPhone' } }, { onSuccess: (r) => ponerNueva(r.token as string) })}>Crear mi llave</button>}</>,
      ojo: 'No cierre esta página hasta terminar. La llave se muestra solo esta vez; si la pierde, vuelva aquí y cree otra.' },
    es27 ? { titulo: 'Abra Atajos y toque el +', dibujo: <Telefono que="App Atajos con el botón más arriba a la derecha"><Barra titulo="Atajos" boton={<Plus size={15} />} toque /><div className="tel-cuadros"><i data-color={1} /><i data-color={2} /><i data-color={7} /><i data-color={6} /></div></Telefono>,
      cuerpo: <p>Busque en su iPhone la app <b>Atajos</b>. Ya viene instalada. Ábrala y toque el <b>+</b>.</p>, ojo: 'Si no la encuentra, deslice hacia abajo en la pantalla de inicio y escriba Atajos.' }
      : { titulo: 'Abra Atajos y toque Automatización', dibujo: <Telefono que="App Atajos en la pestaña Automatización, con el botón más arriba a la derecha"><Barra titulo="Automatización" boton={<Plus size={15} />} toque /><div className="tel-hueco" /><div className="tel-pie"><span>Atajos</span><span data-toque>Automatización</span><span>Galería</span></div></Telefono>,
        cuerpo: <p>Busque en su iPhone la app <b>Atajos</b>. Ya viene instalada. Abajo toque <b>Automatización</b> y después el <b>+</b>.</p>, ojo: 'Si no la encuentra, deslice hacia abajo en la pantalla de inicio y escriba Atajos.' },
    es27 ? { titulo: 'Dígale que arranque al pagar', dibujo: <Telefono que="Buscador con Automatización escrito y la opción Cuando acerco una tarjeta marcada"><Buscar texto="Automatización" /><Fila a={<><span className="tel-icono" data-color={3}><CreditCard size={13} /></span>Cartera</>} /><Fila a="Cuando acerco una tarjeta de pago o pase" toque /></Telefono>,
      cuerpo: <ol><li>En el buscador escriba <b>Automatización</b>.</li><li>Toque <b>Cartera</b>. Puede decir <b>Wallet</b>.</li><li>Toque <b>Cuando acerco una tarjeta de pago o pase</b>.</li></ol>, ojo: 'Tiene que quedar de primero, arriba de todo.' }
      : { titulo: 'Dígale que arranque al pagar', dibujo: <Telefono que="Opciones de Wallet con Ejecutar inmediatamente marcado"><Barra titulo="Wallet" /><Fila a="Mis tarjetas" b={<Check size={14} />} /><Fila a="Ejecutar tras confirmar" /><Fila a="Ejecutar inmediatamente" b={<Check size={14} />} toque /></Telefono>,
        cuerpo: <ol><li>Toque <b>Wallet</b>. En iOS 18 o anterior dice <b>Transacción</b>.</li><li>Marque sus tarjetas.</li><li>Marque <b>Ejecutar inmediatamente</b>.</li><li>Toque <b>Siguiente</b> y después <b>Crear nuevo atajo</b>.</li></ol> },
    { titulo: 'Agregue el envío', dibujo: <Telefono que="Buscador con Obtener contenido de URL escrito y el resultado marcado">{es27 && <Cartera />}<div className="tel-buscar"><Search size={13} /><span>Obtener contenido</span></div><Fila a={<><span className="tel-icono" data-color={1}><Globe size={13} /></span>Obtener contenido de URL</>} toque /></Telefono>,
      cuerpo: <ol><li>En el buscador escriba <b>Obtener contenido de URL</b>.</li><li>Tóquelo para agregarlo{es27 && '. Queda debajo del primer bloque'}.</li></ol>, ojo: 'Hay otros con nombre parecido. Tiene que decir exactamente “Obtener contenido de URL”.' },
    { titulo: 'Pegue la dirección', dibujo: <Telefono que="Bloque Obtener contenido de URL con el espacio de la dirección marcado"><Web><Fila a="URL" b="Pegar aquí" toque /></Web></Telefono>,
      cuerpo: <><p>Copie esta dirección, vuelva a Atajos, toque donde dice <b>URL</b> y péguela.</p><Copiar nombre="la dirección" texto={`${window.location.origin}/api/v1/transacciones`} /></>, ojo: 'Para pegar, deje el dedo puesto en el espacio y toque Pegar.' },
    { titulo: 'Cambie GET por POST', dibujo: <Telefono que="Opciones del bloque con el método POST marcado"><Web><Fila a="Método" b="POST" toque /><Fila a="Encabezados" b="›" /></Web></Telefono>,
      cuerpo: <ol><li>En ese mismo bloque toque la flecha o <b>Mostrar más</b>.</li><li>En <b>Método</b> toque <b>GET</b> y escoja <b>POST</b>.</li></ol> },
    { titulo: 'Ponga su llave', dibujo: <Telefono que="Sección Encabezados con dos espacios: Authorization a la izquierda y Bearer con la llave a la derecha"><Web><Fila a="Encabezados" /><div className="tel-par"><span data-toque><u>1</u>Authorization</span><span data-toque><u>2</u>Bearer cau_…</span></div></Web></Telefono>,
      cuerpo: <><p>Toque <b>Encabezados</b> y agregue uno nuevo. Salen dos espacios.</p>
        <p className="copiar-rotulo"><span className="cuota-n" aria-hidden>1</span><span>En el de la izquierda, <b>Clave</b>, pegue:</span></p><Copiar nombre="Authorization" texto="Authorization" />
        <p className="copiar-rotulo"><span className="cuota-n" aria-hidden>2</span><span>En el de la derecha, <b>Texto</b>, pegue:</span></p>
        {nueva ? <Copiar nombre="mi llave" texto={`Bearer ${nueva}`} /> : <div className="nota-aviso"><p>Su llave ya no está en esta página. Cree otra en el paso 1 y vuelva.</p><button type="button" className="boton chico" onClick={() => ir(0)}>Ir al paso 1</button></div>}</>,
      ojo: 'Péguelo completo, con la palabra Bearer al principio. No le agregue ni le quite nada.' },
    { titulo: 'Agregue los datos de la compra', dibujo: <Telefono que="Cuerpo en JSON con cuatro campos de texto: monto, comercio, tarjeta y nombre"><Web><Fila a="Cuerpo" b="JSON" />{DATOS.map(([k, d]) => <Fila key={k} a={k} b={<Burbuja>{d}</Burbuja>} />)}<Fila a={<><Plus size={12} /> Agregar nuevo campo</>} toque /></Web></Telefono>,
      cuerpo: <><p>En <b>Cuerpo de la solicitud</b> (puede decir <b>Solicitar cuerpo</b>) escoja <b>JSON</b>. Va a agregar cuatro campos. Con cada uno haga lo mismo:</p>
        <ol><li>Toque <b>Agregar nuevo campo</b> y escoja <b>Texto</b>.</li><li>A la izquierda escriba el nombre, en minúscula.</li><li>A la derecha toque {es27 ? <><b>Seleccionar variable</b> y después la burbuja <b>Transacción</b></> : <>la variable <b>Entrada del atajo</b></>}.</li><li>Toque otra vez esa burbuja y escoja el dato.</li></ol>
        <ul className="campos-atajo">{DATOS.map(([k, d, o], i) => <li key={k}><span className="cuota-n" aria-hidden>{i + 1}</span><span><small>Escriba</small><code>{k}</code></span><ChevronRight size={16} aria-hidden /><span><small>Escoja en {variable}</small><b>{d}</b>{o && <small>{o}</small>}</span></li>)}</ul></>,
      ojo: es27 ? 'Escoja siempre la burbuja Transacción, no la que dice Entrada del atajo. Con la otra, los datos llegan vacíos.' : 'Es el paso más largo. Si no ve la burbuja, toque el espacio de la derecha y búsquela encima del teclado.' },
    ...(es27 ? [{ titulo: 'Que no le pregunte cada vez', dibujo: <Telefono que="Primer bloque con Automatización encendida, Confirmar antes de ejecutar apagado y el botón de información"><Cartera><Fila a="Automatización" b={<Llave si />} toque /><Fila a="Confirmar antes de ejecutar" b={<Llave si={false} />} toque /></Cartera><div className="tel-info" data-toque><Info size={14} /> Privacidad</div></Telefono>,
      cuerpo: <ol><li>En el primer bloque <b>encienda</b> Automatización.</li><li><b>Apague</b> Confirmar antes de ejecutar.</li><li>Toque el botón <b>ⓘ</b>, después <b>Privacidad</b>, y permita ejecutarlo con el iPhone bloqueado.</li></ol>, ojo: 'Encendido se ve verde. Apagado se ve gris.' } satisfies Paso] : []),
    { titulo: 'Pruébelo', dibujo: <Telefono que="Atajo terminado con el botón de ejecutar marcado">{es27 && <Cartera />}<Web /><div className="tel-play" data-toque><Play size={17} fill="currentColor" /></div></Telefono>,
      cuerpo: <><ol><li>Toque <b>▶</b>.</li><li>Si pide permiso para conectarse, toque <b>Permitir siempre</b>.</li><li>Vuelva a esta página.</li></ol>
        <div role="status">{reciente ? <div className="nota-ok"><p><b>Llegó. Su iPhone ya está conectado.</b> {reciente.detalle}.</p></div> : <p className="esperando"><i aria-hidden />Esperando la prueba de su iPhone. Aquí le avisamos apenas llegue.</p>}</div></>,
      ojo: reciente ? undefined : 'Si pasa un minuto y no llega, revise que diga POST y que su llave empiece con Bearer.' },
    { titulo: 'Haga una compra', dibujo: <Telefono que="iPhone acercado para pagar"><div className="tel-pago"><CreditCard size={34} /><b>Listo</b><span className="ondas"><i /><i /><i /></span></div></Telefono>,
      cuerpo: <p>Pague en una tienda acercando el iPhone. La compra aparece sola en <b>Wallet</b>, en el menú de Quioro, y usted la aprueba.</p>, ojo: 'Las compras en línea y las de la tarjeta física no llegan solas. Esas se anotan a mano.', sigue: 'Terminar' },
  ];
  const i = Math.min(n, pasos.length - 1);
  const p = pasos[i]!;
  const falta = i === 0 && !nueva;
  return (
    <section className="panel guia-iphone" id="guia-iphone" aria-label="Manual para conectar su iPhone">
      <div className="panel-alto"><h2>Conecte su iPhone paso a paso</h2><Smartphone size={20} aria-hidden /></div>
      {i === 0 && <><p className="suave">Hágalo en el mismo iPhone. Va a pasar de esta página a la app Atajos y de vuelta: en cada paso aquí le decimos qué tocar allá.</p>
        {local && <p className="nota-aviso">Esta dirección solo funciona en este equipo. Para usarla con el iPhone, abra Quioro publicado en internet.</p>}
        <div className="guia-version"><Pestanas<Ios> etiqueta="Versión de iOS" valor={ios} cambiar={setIos} opciones={[['27', 'iOS 27'], ['26', 'iOS 26 o anterior']]} /><small>¿No sabe cuál tiene? En el iPhone abra Ajustes, General, Información y vea “Versión de iOS”.</small></div></>}
      <div className="guia-avance"><span>Paso {i + 1} de {pasos.length}</span><div className="medidor" aria-hidden><i style={{ width: `${((i + 1) / pasos.length) * 100}%` }} /></div></div>
      <div className="guia-paso" data-sin-dibujo={!p.dibujo || undefined}>
        {p.dibujo}
        <div className="guia-texto"><h3>{p.titulo}</h3>{p.cuerpo}{p.ojo && <p className="guia-ojo"><Info size={16} aria-hidden /><span>{p.ojo}</span></p>}</div>
      </div>
      <div className="guia-botones">
        <button type="button" className="boton" disabled={i === 0} onClick={() => ir(i - 1)}><ChevronLeft size={17} aria-hidden />Atrás</button>
        <button type="button" className="boton primario" onClick={() => ir(i === pasos.length - 1 ? 0 : i + 1)}>{p.sigue ?? (falta ? 'Ya tengo una llave' : 'Ya lo hice, siguiente')}{!p.sigue && <ChevronRight size={17} aria-hidden />}</button>
      </div>
      <small className="suave">Los dibujos son una guía: en su teléfono puede cambiar alguna palabra o el lugar de un botón.</small>
    </section>
  );
}
