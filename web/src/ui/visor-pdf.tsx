import { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import trabajador from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { Carga } from './base.tsx';

pdfjs.GlobalWorkerOptions.workerSrc = trabajador;
type Pagina = pdfjs.PDFPageProxy;

/** Cada hoja se dibuja a la medida de la pantalla. Los teléfonos no muestran un PDF dentro de una página, por eso no se usa el visor del navegador. */
function Hoja({ pagina, ancho, n, total }: { pagina: Pagina; ancho: number; n: number; total: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !ancho) return;
    const nitidez = Math.min(window.devicePixelRatio || 1, 2.5);
    const viewport = pagina.getViewport({ scale: ancho * nitidez / pagina.getViewport({ scale: 1 }).width });
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const dibujo = pagina.render({ canvas, viewport });
    dibujo.promise.catch((e: Error) => { if (e.name !== 'RenderingCancelledException') console.error(e); });
    return () => dibujo.cancel();
  }, [pagina, ancho]);
  return <canvas ref={ref} style={{ width: ancho }} role="img" aria-label={`Página ${n} de ${total}`} />;
}

export default function VisorPdf({ archivo, zoom }: { archivo: Blob; zoom: number }) {
  const caja = useRef<HTMLDivElement>(null);
  const [paginas, setPaginas] = useState<Pagina[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const [medida, setMedida] = useState(0);
  useEffect(() => {
    let vivo = true;
    let tarea: pdfjs.PDFDocumentLoadingTask | undefined;
    (async () => {
      const data = new Uint8Array(await archivo.arrayBuffer());
      if (!vivo) return;
      tarea = pdfjs.getDocument({ data });
      const doc = await tarea.promise;
      const lista = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)));
      if (vivo) setPaginas(lista);
    })().catch((e: unknown) => { if (vivo) { console.error(e); setFallo(true); } });
    return () => { vivo = false; void tarea?.destroy(); };
  }, [archivo]);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setMedida(Math.floor(e!.contentRect.width)));
    o.observe(caja.current!);
    return () => o.disconnect();
  }, []);
  // Un recibo pequeño no se estira a todo lo ancho.
  const natural = (p: Pagina) => p.getViewport({ scale: 1 }).width * 1.45;
  return <div className="visor" ref={caja}>{fallo ? <p className="nota-aviso">No se pudo mostrar aquí. Descárguelo para verlo.</p> : !paginas ? <Carga /> : paginas.map((p, i) => <Hoja key={i} pagina={p} ancho={Math.round(Math.min(medida, natural(p)) * zoom)} n={i + 1} total={paginas.length} />)}</div>;
}
