import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { formatoCorto, formatoDinero } from '../../../shared/dinero.ts';
import { diaDe, diasDelMes, fechaLarga, mesCorto, nombreMes } from '../../../shared/fechas.ts';
import type { ResumenMes } from '../../../shared/presupuesto.ts';

function usarAncho() {
  const ref = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const o = new ResizeObserver(([e]) => setAncho(Math.floor(e!.contentRect.width)));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, ancho] as const;
}
/** Marcas redondas (1, 2 o 5 por potencia de diez) que cubren el rango. */
function marcas(min: number, max: number, n = 4): number[] {
  const bruto = Math.max(max - min, 100) / n;
  const pot = 10 ** Math.floor(Math.log10(bruto));
  const paso = [1, 2, 5, 10].map((k) => k * pot).find((k) => k >= bruto)!;
  const r: number[] = [];
  for (let x = Math.floor(min / paso) * paso; x < max + paso; x += paso) r.push(x);
  return r;
}

/** El cauce: cómo sube y baja el dinero del mes. Línea llena = ya pasó; punteada = lo previsto. */
export function Cauce({ mes, resumen, alto = 230 }: { mes: string; resumen: ResumenMes; alto?: number }) {
  const [ref, ancho] = usarAncho();
  const [sobre, setSobre] = useState<number | null>(null);
  const { cauce, pendientes } = resumen;
  const m = { i: 58, d: 14, a: 16, b: 26 };
  const valores = cauce.map((c) => c.saldo);
  const ejes = marcas(Math.min(0, ...valores), Math.max(0, ...valores), 3);
  const [min, max] = [ejes[0]!, ejes.at(-1)!];
  const x = (dia: number) => m.i + (dia - 1) / (cauce.length - 1) * Math.max(ancho - m.i - m.d, 1);
  const y = (v: number) => m.a + (max - v) / (max - min) * (alto - m.a - m.b);
  const camino = (puntos: typeof cauce) => puntos.map((p, i) => `${i ? 'L' : 'M'}${x(p.dia).toFixed(1)},${y(p.saldo).toFixed(1)}`).join('');
  const reales = cauce.filter((c) => !c.proyectado);
  const previstos = cauce.slice(Math.max(reales.length - 1, 0));
  const ultimo = reales.at(-1);
  const punto = sobre != null ? cauce[sobre - 1] : undefined;
  const mover = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setSobre(Math.min(cauce.length, Math.max(1, Math.round((px - m.i) / Math.max(ancho - m.i - m.d, 1) * (cauce.length - 1)) + 1)));
  };
  const area = (p: typeof cauce) => (p.length > 1 ? `${camino(p)}L${x(p.at(-1)!.dia)},${y(0)}L${x(p[0]!.dia)},${y(0)}Z` : '');
  return (
    <div className="grafico" ref={ref} style={{ height: alto }}>
      {ancho > 0 && (
        <svg width={ancho} height={alto} role="img" tabIndex={0} aria-label={`Saldo del mes día a día. Al cierre: ${formatoDinero(resumen.al_cierre)}.`}
          onPointerMove={mover} onPointerDown={mover} onPointerLeave={() => setSobre(null)} onBlur={() => setSobre(null)}
          onKeyDown={(e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); setSobre((s) => Math.min(cauce.length, Math.max(1, (s ?? ultimo?.dia ?? 1) + d))); } }}>
          {ejes.map((v) => <g key={v}><line className={v === 0 ? 'eje' : 'guia'} x1={m.i} x2={ancho - m.d} y1={y(v)} y2={y(v)} /><text x={m.i - 8} y={y(v) + 4} textAnchor="end">{formatoCorto(v)}</text></g>)}
          {[1, 8, 15, 22, cauce.length].map((d) => <text key={d} x={x(d)} y={alto - 6} textAnchor="middle">{d}</text>)}
          <path d={area(reales)} className="agua" /><path d={area(previstos)} className="agua tenue" />
          <path d={camino(previstos)} className="linea prevista" /><path d={camino(reales)} className="linea" />
          {ultimo && <circle cx={x(ultimo.dia)} cy={y(ultimo.saldo)} r={5} className="nudo" />}
          {punto && <><line className="mira" x1={x(punto.dia)} x2={x(punto.dia)} y1={m.a} y2={alto - m.b} /><circle cx={x(punto.dia)} cy={y(punto.saldo)} r={5} className="nudo" /></>}
        </svg>
      )}
      {punto && (
        <div className="globo" style={{ left: Math.min(Math.max(x(punto.dia), 100), Math.max(ancho - 100, 100)) }}>
          <b>{formatoDinero(punto.saldo)}</b><span>{punto.dia} de {nombreMes(mes, false)}{punto.proyectado ? ', previsto' : ''}</span>
          {punto.proyectado && pendientes.filter((p) => diaDe(p.fecha) === punto.dia).slice(0, 4).map((p) => <span key={`${p.partida_id}${p.fecha}`}>{p.tipo === 'ingreso' ? '+' : '−'}{formatoCorto(p.monto)} {p.nombre}</span>)}
        </div>
      )}
    </div>
  );
}

export interface Serie { clave: string; nombre: string; color: number }
/** Columnas agrupadas por mes, con leyenda, detalle al pasar y tabla equivalente. */
/** Un punto puede ser un mes (AAAA-MM) o un día (AAAA-MM-DD). */
const corto = (k: string) => (k.length > 7 ? String(diaDe(k)) : mesCorto(k));
const largo = (k: string) => (k.length > 7 ? fechaLarga(k) : nombreMes(k));
export function Columnas({ datos, series, alto = 220 }: { datos: ({ mes: string } & Record<string, number | string>)[]; series: Serie[]; alto?: number }) {
  const [ref, ancho] = usarAncho();
  const [sobre, setSobre] = useState<number | null>(null);
  const m = { i: 58, d: 6, a: 10, b: 26 };
  const v = (d: Record<string, number | string>, k: string) => Number(d[k]) || 0;
  const valores = datos.flatMap((d) => series.map((s) => v(d, s.clave)));
  const ejes = marcas(Math.min(0, ...valores), Math.max(...valores, 1));
  const [min, max] = [ejes[0]!, ejes.at(-1)!];
  const banda = Math.max(ancho - m.i - m.d, 1) / datos.length;
  const grosor = Math.max(3, Math.min(24, (banda * 0.7 - 2 * (series.length - 1)) / series.length));
  const y = (n: number) => m.a + (max - n) / (max - min) * (alto - m.a - m.b);
  const punto = sobre != null ? datos[sobre] : undefined;
  return (
    <figure className="figura">
      {series.length > 1 && <div className="leyenda">{series.map((s) => <span key={s.clave}><i data-color={s.color} />{s.nombre}</span>)}</div>}
      <div className="grafico" ref={ref} style={{ height: alto }}>
        {ancho > 0 && (
          <svg width={ancho} height={alto} role="img" aria-label={`${series.map((s) => s.nombre).join(', ')} por fecha. Los valores están en la tabla.`} onPointerLeave={() => setSobre(null)}>
            {ejes.map((n) => <g key={n}><line className={n === 0 ? 'eje' : 'guia'} x1={m.i} x2={ancho - m.d} y1={y(n)} y2={y(n)} /><text x={m.i - 8} y={y(n) + 4} textAnchor="end">{formatoCorto(n)}</text></g>)}
            {datos.map((d, i) => {
              const centro = m.i + banda * (i + 0.5);
              const inicio = centro - (grosor * series.length + 2 * (series.length - 1)) / 2;
              return (
                <g key={d.mes} opacity={sobre == null || sobre === i ? 1 : 0.45}>
                  {series.map((s, k) => {
                    const valor = v(d, s.clave);
                    const alt = Math.abs(y(valor) - y(0));
                    const h = valor < 0 ? -1 : 1; // una pérdida se dibuja hacia abajo del cero
                    const r = Math.min(4, alt, grosor / 2);
                    const x0 = inicio + k * (grosor + 2);
                    return alt > 0 && <path key={s.clave} data-color={s.color} className="columna" d={`M${x0},${y(0)}v${-h * (alt - r)}q0,${-h * r} ${r},${-h * r}h${grosor - 2 * r}q${r},0 ${r},${h * r}v${h * (alt - r)}z`} />;
                  })}
                  {(datos.length - 1 - i) % Math.ceil(28 / banda) === 0 && <text x={centro} y={alto - 6} textAnchor="middle">{corto(d.mes)}</text>}
                  <rect x={m.i + banda * i} y={0} width={banda} height={alto} fill="transparent" onPointerEnter={() => setSobre(i)} onPointerDown={() => setSobre(i)} />
                </g>
              );
            })}
          </svg>
        )}
        {punto && <div className="globo" style={{ left: Math.min(Math.max(m.i + banda * (sobre! + 0.5), 100), Math.max(ancho - 100, 100)) }}><b>{largo(punto.mes)}</b>{series.map((s) => <span key={s.clave}>{s.nombre}: {formatoDinero(v(punto, s.clave))}</span>)}</div>}
      </div>
      <details><summary>Ver en tabla</summary><div className="tabla-caja"><table><thead><tr><th>Fecha</th>{series.map((s) => <th key={s.clave} className="num">{s.nombre}</th>)}</tr></thead>
        <tbody>{datos.map((d) => <tr key={d.mes}><td>{largo(d.mes)}</td>{series.map((s) => <td key={s.clave} className="num">{formatoDinero(v(d, s.clave))}</td>)}</tr>)}</tbody></table></div></details>
    </figure>
  );
}

/** Gasto de cada día del mes, en barras. */
export function GastoDiario({ mes, datos, alto = 120 }: { mes: string; datos: { fecha: string; gasto: number }[]; alto?: number }) {
  const [ref, ancho] = usarAncho();
  const [sobre, setSobre] = useState<number | null>(null);
  const dias = diasDelMes(mes);
  const porDia = new Map(datos.map((d) => [diaDe(d.fecha), d.gasto]));
  const ejes = marcas(0, Math.max(...porDia.values(), 1), 2);
  const max = ejes.at(-1)!;
  const m = { i: 58, d: 4, a: 8, b: 22 };
  const paso = Math.max(ancho - m.i - m.d, 1) / dias;
  const y = (v: number) => m.a + (1 - v / max) * (alto - m.a - m.b);
  const centro = (d: number) => m.i + paso * (d - 0.5);
  return (
    <div className="grafico" ref={ref} style={{ height: alto }}>
      {ancho > 0 && (
        <svg width={ancho} height={alto} role="img" aria-label={`Gasto por día en ${nombreMes(mes)}. Los montos están en la lista de movimientos.`} onPointerLeave={() => setSobre(null)}>
          {ejes.map((v) => <g key={v}><line className={v === 0 ? 'eje' : 'guia'} x1={m.i} x2={ancho - m.d} y1={y(v)} y2={y(v)} /><text x={m.i - 8} y={y(v) + 4} textAnchor="end">{formatoCorto(v)}</text></g>)}
          {[1, 8, 15, 22, dias].map((d) => <text key={d} x={centro(d)} y={alto - 5} textAnchor="middle">{d}</text>)}
          {Array.from({ length: dias }, (_, i) => i + 1).map((d) => {
            const v = Math.max(porDia.get(d) ?? 0, 0);
            const g = Math.max(3, Math.min(16, paso * 0.62));
            const h = alto - m.b - y(v);
            const r = Math.min(3, h, g / 2);
            return <g key={d} opacity={sobre == null || sobre === d ? 1 : 0.35}>{v > 0 && <path className="dia-barra" d={`M${centro(d) - g / 2},${alto - m.b}v${-(h - r)}q0,${-r} ${r},${-r}h${g - 2 * r}q${r},0 ${r},${r}v${h - r}z`} />}<rect x={m.i + paso * (d - 1)} y={0} width={paso} height={alto} fill="transparent" onPointerEnter={() => setSobre(d)} onPointerDown={() => setSobre(d)} /></g>;
          })}
        </svg>
      )}
      {sobre != null && <div className="globo" style={{ left: Math.min(Math.max(centro(sobre), 80), Math.max(ancho - 80, 80)) }}><b>{formatoDinero(porDia.get(sobre) ?? 0)}</b><span>{sobre} de {nombreMes(mes, false)}</span></div>}
    </div>
  );
}
