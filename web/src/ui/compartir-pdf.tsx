import { useEffect, useRef, useState } from 'react';
import { Download, Printer, Share2 } from 'lucide-react';
import { avisar } from './avisos.ts';
import { Carga, Ventana } from './base.tsx';

/** Prepara el PDF al abrirse: así el teléfono deja compartirlo con un solo toque. */
export function CompartirPdf({ titulo, preparar, cerrar }: { titulo: string; preparar: () => Promise<Blob>; cerrar: () => void }) {
  const [pdf, setPdf] = useState<{ archivo: File; url: string } | null>(null);
  const [fallo, setFallo] = useState(false);
  const inicial = useRef({ titulo, preparar });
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
    <Ventana titulo="Compartir en PDF" cerrar={cerrar}><div className="cuerpo opciones">
      {fallo ? <p className="nota-aviso">No se pudo preparar el PDF. Cierre esta ventana e intente de nuevo.</p> : !pdf ? <Carga /> : <>
        {puede && <button type="button" className="boton primario" onClick={() => void compartir()}><Share2 size={16} aria-hidden />Compartir por WhatsApp, correo u otra app</button>}
        <a className={puede ? 'boton' : 'boton primario'} href={pdf.url} download={pdf.archivo.name}><Download size={16} aria-hidden />Descargar</a>
        <a className="boton" href={pdf.url} target="_blank" rel="noreferrer"><Printer size={16} aria-hidden />Abrir para imprimir</a>
        {!puede && <small>Este navegador no abre el menú de compartir. Descárguelo y adjúntelo, o entre desde su celular.</small>}</>}
    </div></Ventana>
  );
}
