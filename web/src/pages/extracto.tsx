import { useRef, useState } from 'react';
import { ChevronLeft, FileSpreadsheet, Upload } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { fechaCorta, mesDe } from '../../../shared/fechas.ts';
import { pedir, usar, usarAccion } from '../api.ts';
import { COLUMNAS, leerExtracto, type Columna, type Renglon } from '../extracto.ts';
import { ErrorHoja, leerHoja, reconocer, type Tabla } from '../hoja.ts';
import type { Categoria, Cuenta } from '../tipos.ts';
import { avisar } from '../ui/avisos.ts';
import { Carga, detalleCuenta, Dinero, Encabezado, esTarjeta, opcionesCategoria, Pestanas, Vacio } from '../ui/base.tsx';

type Estado = 'nuevo' | 'parecido' | 'subido';
interface Revision { estado: Estado; con: { fecha: string; comercio: string; wallet: boolean } | null; categoria_id: number | null }
interface Fila extends Renglon, Revision { n: number; va: boolean }
const ROTULOS: Record<Columna, string> = { fecha: 'Fecha', comercio: 'Descripción', debito: 'Lo que sale (débito)', credito: 'Lo que entra (crédito)', monto: 'Monto en una sola columna', tipo: 'Tipo (débito o crédito)' };
const cuantos = (n: number) => `${n} ${n === 1 ? 'movimiento' : 'movimientos'}`;

export default function Extracto() {
  const [q] = useSearchParams();
  const cuentas = usar<Cuenta[]>('/cuentas');
  const categorias = usar<Categoria[]>('/categorias');
  const accion = usarAccion();
  const navegar = useNavigate();
  const [escogida, setEscogida] = useState(Number(q.get('cuenta')) || 0);
  const [hoja, setHoja] = useState<{ nombre: string; tabla: Tabla; titulos: number } | null>(null);
  const [col, setCol] = useState<Record<Columna, number> | null>(null);
  const [positivo, setPositivo] = useState<'gasto' | 'ingreso'>('ingreso');
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [ver, setVer] = useState<Estado>('nuevo');
  const [presupuesto, setPresupuesto] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const turno = useRef(0);
  if (!cuentas.data || !categorias.data) return <Carga error={cuentas.error ?? categorias.error} />;
  const opciones = cuentas.data.filter((c) => c.activo && c.tipo !== 'efectivo');
  const cuenta = opciones.find((c) => c.id === escogida) ?? (opciones.length === 1 ? opciones[0] : undefined);

  /** Por mes, para que el servidor reciba poco a la vez. Las filas de un mismo día siempre van juntas. */
  const porMes = (l: Fila[]) => [...Map.groupBy(l, (x) => mesDe(x.fecha)).values()];
  const cuerpo = (l: Fila[]) => l.map(({ fecha, tipo, monto, comercio, categoria_id }) => ({ fecha, tipo, monto, comercio, categoria_id }));
  const revisar = async (h: NonNullable<typeof hoja>, c: Record<Columna, number>, p: 'gasto' | 'ingreso', id: number) => {
    const mio = ++turno.current;
    setFilas(null);
    if (c.fecha < 0 || (c.monto < 0 && c.debito < 0 && c.credito < 0)) return;
    const leidas = leerExtracto(h.tabla, h.titulos, c, p).map((x, n): Fila => ({ ...x, n, estado: 'nuevo', con: null, categoria_id: null, va: true }));
    const meses = porMes(leidas);
    if (meses.some((m) => m.length > 500)) return avisar('Hay más de 500 movimientos en un mismo mes. Divida el archivo.', 'error');
    try {
      for (const m of meses) {
        const r = await pedir<Revision[]>('/extracto/revisar', 'POST', { cuenta_id: id, filas: cuerpo(m) });
        for (const [i, x] of m.entries()) Object.assign(x, r[i], { va: r[i]!.estado === 'nuevo' });
      }
      if (mio === turno.current) { setFilas(leidas); setVer(leidas.some((x) => x.estado === 'nuevo') ? 'nuevo' : leidas.some((x) => x.estado === 'parecido') ? 'parecido' : 'subido'); }
    } catch (e) { avisar((e as Error).message, 'error'); }
  };
  const abrir = async (f: File | undefined) => {
    if (!f || !cuenta) return;
    try {
      const tabla = await leerHoja(f), r = reconocer(tabla, COLUMNAS);
      const h = { nombre: f.name, tabla, titulos: r.titulos };
      // En una tarjeta de crédito, el banco pone las compras en positivo.
      const p = cuenta.tipo === 'credito' ? 'gasto' : 'ingreso';
      setHoja(h); setCol(r.columnas); setPositivo(p); setAbierto(r.columnas.fecha < 0 || r.columnas.comercio < 0 || (r.columnas.monto < 0 && r.columnas.debito < 0 && r.columnas.credito < 0));
      await revisar(h, r.columnas, p, cuenta.id);
    } catch (x) { if (!(x instanceof ErrorHoja)) console.error(x); avisar(x instanceof ErrorHoja ? x.message : 'No se pudo leer el archivo. Descárguelo en Excel o CSV.', 'error'); }
  };
  const cambiar = (n: number, x: Partial<Fila>) => setFilas((l) => l && l.map((f) => (f.n === n ? { ...f, ...x } : f)));
  const van = filas?.filter((f) => f.va) ?? [];
  const guardar = async () => {
    if (!filas || !cuenta) return;
    setOcupado(true);
    let guardados = 0, cerrados = 0;
    try {
      for (const m of porMes(filas)) {
        const escogidas = m.flatMap((f, i) => (f.va ? [i] : []));
        if (!escogidas.length) continue;
        const r = await accion.mutateAsync({ ruta: '/extracto', cuerpo: { cuenta_id: cuenta.id, en_presupuesto: presupuesto, filas: cuerpo(m), escogidas } });
        guardados += Number(r.guardados); cerrados += Number(r.cerrados);
      }
      avisar(`${cuantos(guardados)} en ${cuenta.nombre}${cerrados ? `. ${cuantos(cerrados)} de meses cerrados no se contaron en el presupuesto` : ''}`);
      navegar(`/${esTarjeta(cuenta.tipo) ? 'tarjetas' : 'cuentas'}/${cuenta.id}${van[0] ? `?mes=${mesDe(van.map((x) => x.fecha).sort().at(-1)!)}` : ''}`);
    } catch { /* el aviso ya se mostró */ } finally { setOcupado(false); }
  };
  const total = (tipo: string) => van.filter((f) => f.tipo === tipo).reduce((t, f) => t + f.monto, 0);
  const deVer = filas?.filter((f) => f.estado === ver) ?? [];
  const cuantas = (e: Estado) => filas?.filter((f) => f.estado === e).length ?? 0;
  const sueltas = opcionesCategoria(categorias.data);
  const escoger = <label className="boton primario" aria-disabled={!cuenta || undefined}><Upload size={17} aria-hidden />{hoja ? 'Escoger otro archivo' : 'Escoger el archivo'}<input className="oculto" type="file" disabled={!cuenta} accept=".xlsx,.csv,.txt,.xls" onChange={(e) => { void abrir(e.target.files?.[0]); e.target.value = ''; }} /></label>;
  const campoCuenta = <div className="campo"><label htmlFor="x-cuenta">De cuál cuenta o tarjeta es</label><select id="x-cuenta" value={cuenta?.id ?? ''} onChange={(e) => { const id = Number(e.target.value); setEscogida(id); if (hoja && col) { const p = opciones.find((c) => c.id === id)?.tipo === 'credito' ? 'gasto' : 'ingreso'; setPositivo(p); void revisar(hoja, col, p, id); } }}><option value="" disabled>Escoja una</option>{opciones.map((c) => <option key={c.id} value={c.id}>{c.nombre} ({detalleCuenta(c)})</option>)}</select></div>;
  return (
    <>
      <Link to={cuenta && esTarjeta(cuenta.tipo) ? '/tarjetas' : '/cuentas'} className="volver"><ChevronLeft size={16} aria-hidden />{cuenta && esTarjeta(cuenta.tipo) ? 'Tarjetas' : 'Cuentas'}</Link>
      <Encabezado titulo="Subir estado de cuenta" bajada={hoja?.nombre ?? 'Traiga los movimientos del banco sin escribirlos uno por uno.'}>{hoja && escoger}</Encabezado>
      {opciones.length === 0 ? <section className="panel"><Vacio titulo="Primero agregue su cuenta" accion={<Link className="boton primario" to="/cuentas">Ir a Cuentas</Link>}>Los movimientos del banco se guardan en una cuenta o tarjeta.</Vacio></section>
        : !hoja || !col ? <section className="panel subir"><FileSpreadsheet size={40} aria-hidden /><h2>Descargue sus movimientos del banco en Excel o CSV</h2><p>En la página de su banco, entre a los movimientos de la cuenta y busque «Descargar» o «Exportar». Aquí va a poder revisarlos antes de guardar, y si ya subió algunos no se repiten.</p>{campoCuenta}<div className="acciones">{escoger}</div><p className="suave">El archivo se lee en su equipo y no se guarda. No sirve en PDF.</p></section>
          : <>
            <details className="panel mapa" open={abierto} onToggle={(x) => setAbierto(x.currentTarget.open)}><summary>{cuenta?.nombre}: qué es cada columna <small>{Object.values(col).filter((i) => i >= 0).length} reconocidas</small></summary><div className="mapa-campos">{campoCuenta}{(Object.keys(ROTULOS) as Columna[]).map((k) => <div key={k} className="campo"><label htmlFor={`x-${k}`}>{ROTULOS[k]}</label><select id={`x-${k}`} value={col[k]} onChange={(e) => { const c = { ...col, [k]: Number(e.target.value) }; setCol(c); if (cuenta) void revisar(hoja, c, positivo, cuenta.id); }}><option value={-1}>No viene</option>{(hoja.tabla[hoja.titulos] ?? []).map((t, i) => <option key={i} value={i}>{t || `Columna ${i + 1}`}</option>)}</select></div>)}
              {col.debito < 0 && col.credito < 0 && col.monto >= 0 && <div className="campo"><label htmlFor="x-signo">Un monto sin signo menos es</label><select id="x-signo" value={positivo} onChange={(e) => { const p = e.target.value as 'gasto'; setPositivo(p); if (cuenta) void revisar(hoja, col, p, cuenta.id); }}><option value="gasto">Un gasto</option><option value="ingreso">Dinero que entra</option></select></div>}</div></details>
            {!filas ? (col.fecha < 0 || (col.monto < 0 && col.debito < 0 && col.credito < 0) ? <p className="nota-aviso">Indique cuál columna es la fecha y cuál el monto.</p> : <Carga />) : filas.length === 0 ? <section className="panel"><Vacio titulo="No se encontraron movimientos">Revise que la fecha y el monto apunten a la columna correcta.</Vacio></section> : <>
              <div className="barra-filtros"><Pestanas etiqueta="Mostrar" valor={ver} cambiar={setVer} opciones={[['nuevo', `Nuevos (${cuantas('nuevo')})`], ['parecido', `Quizá ya anotados (${cuantas('parecido')})`], ['subido', `Ya subidos (${cuantas('subido')})`]]} /></div>
              {ver === 'parecido' && deVer.length > 0 && <p className="suave">Tienen el mismo monto y casi la misma fecha que algo que ya anotó. Marque solo los que de verdad falten.</p>}
              <section className="panel tablero">{deVer.length === 0 ? <p className="suave relleno">Ninguno.</p> : <ul className="lista extracto">{deVer.map((f) => (
                <li key={f.n}>{f.estado !== 'subido' && <input type="checkbox" checked={f.va} aria-label={`Guardar ${f.comercio || 'movimiento'} del ${fechaCorta(f.fecha)}`} onChange={(e) => cambiar(f.n, { va: e.target.checked })} />}
                  <span className="crece"><b>{f.comercio || 'Sin descripción'}</b><small>{fechaCorta(f.fecha)}{f.con && `. Parecido a ${f.con.comercio || 'uno sin descripción'} del ${fechaCorta(f.con.fecha)}${f.con.wallet ? ', que está en Wallet por aprobar' : ''}`}</small></span>
                  {f.tipo === 'gasto' && f.estado !== 'subido' && <select aria-label={`Categoría de ${f.comercio}`} value={f.categoria_id ?? ''} disabled={!f.va} onChange={(e) => { const id = Number(e.target.value) || null; setFilas((l) => l && l.map((x) => (x.n === f.n || (id && !x.categoria_id && x.tipo === 'gasto' && x.comercio === f.comercio) ? { ...x, categoria_id: id } : x))); }}>{sueltas.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>}
                  <Dinero v={f.tipo === 'gasto' ? -f.monto : f.monto} m={cuenta?.moneda} signo tono={f.tipo === 'ingreso' ? 'positivo' : undefined} /></li>))}</ul>}</section>
              <section className="panel guardar-extracto"><label className="marcar"><input type="checkbox" checked={presupuesto} onChange={(e) => setPresupuesto(e.target.checked)} /><span><b>Contarlos también en el presupuesto</b><small>Solo si no los ha anotado ahí. El salario o los recibos que ya están en su presupuesto se contarían dos veces.</small></span></label>
                <span className="suave">Entra <b><Dinero v={total('ingreso')} m={cuenta?.moneda} /></b>, sale <b><Dinero v={total('gasto')} m={cuenta?.moneda} /></b></span>
                <button type="button" className="boton primario" disabled={!van.length || ocupado} onClick={() => void guardar()}>{ocupado ? 'Guardando…' : `Guardar ${cuantos(van.length)}`}</button></section></>}
          </>}
    </>
  );
}
