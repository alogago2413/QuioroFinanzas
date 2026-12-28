import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Download, Share2, ZoomIn, ZoomOut } from 'lucide-react';
import { avisar } from './avisos.ts';
import { Carga, Ventana } from './base.tsx';

const VisorPdf = lazy(() => import('./visor-pdf.tsx'));
const ZOOMS = [1, 1.5, 2, 3];
export const aBase64 = (archivo: Blob) => new Promise<string>((ok, mal) => { const l = new FileReader(); l.onload = () => ok(String(l.result).split(',')[1] ?? ''); l.onerror = () => mal(l.error); l.readAsDataURL(archivo); });

/** Cualquier PDF del sistema se ve aquí mismo, con sus botones para descargarlo o compartirlo. `botones` agrega los propios de cada documento. */
export function CompartirPdf({ titulo, preparar, cerrar, ventana = titulo, arriba, botones }: { titulo: string; preparar: () => Promise<Blob>; cerrar: () => void; ventana?: string; arriba?: ReactNode; botones?: (archivo: File) => ReactNode }) {
  const [pdf, setPdf] = useState<{ archivo: File; url: string } | null>(null);
  const [fallo, setFallo] = useState(false);
  const [zoom, setZoom] = useState(0);
  const inicial = useRef({ titulo, preparar });
  // Se prepara al abrirse: así el teléfono deja compartirlo con un solo toque.
  useEffect(() => {
    let vivo = true;
    let url = '';
    inicial.current.preparar().then((blob) => {
      if (!vivo) return;
      url = URL.createObjectURL(blob);
      const nombre = `${inicial.current.titulo.normalize('NFD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-') || 'Caudal'}.pdf`;
      setPdf({ archivo: new File([blob], nombre, { type: 'application/pdf' }), url });
    }).catch((e: unknown) => { console.error(e); if (vivo) setFallo(true); });
    return () => { vivo = false; if (url) setTimeout(() => URL.revokeObjectURL(url), 60_000); };
  }, []);
  const puede = pdf && typeof navigator.canShare === 'function' && navigator.canShare({ files: [pdf.archivo] });
  const compartir = () => pdf && navigator.share({ files: [pdf.archivo], title: titulo })
    .catch((e: Error) => { if (e.name !== 'AbortError') avisar('No se pudo compartir. Descárguelo y envíelo.', 'error'); });
  return (
    <Ventana titulo={ventana} cerrar={cerrar} ancha>
      {arriba && <div className="visor-arriba">{arriba}</div>}
      <div className="visor-caja">
        {fallo ? <p className="nota-aviso">No se pudo preparar el PDF. Cierre esta ventana e intente de nuevo.</p> : !pdf ? <Carga /> : <Suspense fallback={<Carga />}><VisorPdf archivo={pdf.archivo} zoom={ZOOMS[zoom]!} /></Suspense>}
      </div>
      {pdf && <footer className="visor-pie">
        <span className="visor-zoom"><button type="button" className="icono" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)} aria-label="Alejar" title="Alejar"><ZoomOut size={18} /></button><button type="button" className="icono" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)} aria-label="Acercar" title="Acercar"><ZoomIn size={18} /></button></span>
        {botones?.(pdf.archivo)}
        {puede && <button type="button" className="boton" onClick={() => void compartir()}><Share2 size={16} aria-hidden />Compartir</button>}
        <a className={botones ? 'boton' : 'boton primario'} href={pdf.url} download={pdf.archivo.name}><Download size={16} aria-hidden />Descargar</a>
      </footer>}
    </Ventana>
  );
}
