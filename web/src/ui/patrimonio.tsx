import { nombreMes } from '../../../shared/fechas.ts';
import { usar } from '../api.ts';
import { Dinero } from './base.tsx';
import { Columnas } from './graficos.tsx';

interface Punto { mes: string; cuentas: number; ahorros: number; guardado: number; tarjetas: number; deudas: number; total: number }
const PARTES = [['cuentas', 'En sus cuentas'], ['ahorros', 'Ahorros'], ['guardado', 'Dinero guardado'], ['tarjetas', 'Tarjetas de crédito'], ['deudas', 'Deudas']] as const;
/** Un solo número que dice si va mejorando: lo que tiene menos lo que debe. Siempre es el de hoy, sin importar las fechas del reporte. */
export function Patrimonio() {
  const { data: d } = usar<Punto[]>('/patrimonio');
  const hoy = d?.at(-1);
  if (!d || !hoy || PARTES.every(([k]) => d.every((p) => p[k] === 0))) return null;
  const antes = d.length > 1 ? d[0]! : undefined;
  const cambio = antes ? hoy.total - antes.total : 0;
  return (
    <section className="panel en-que">
      <div className="detalle-cat"><h2>Lo que tiene menos lo que debe</h2><p className="cifra"><Dinero v={hoy.total} tono={hoy.total < 0 ? 'negativo' : undefined} /></p>
        {antes && cambio !== 0 && <p className="suave">{cambio > 0 ? 'Subió' : 'Bajó'} <Dinero v={Math.abs(cambio)} /> desde {nombreMes(antes.mes)}.</p>}
        <dl className="cuenta">{PARTES.filter(([k]) => hoy[k] !== 0).map(([k, t]) => <div key={k}><dt>{t}</dt><dd><Dinero v={hoy[k]} /></dd></div>)}</dl></div>
      {antes && <div className="detalle-cat"><h2>Cómo ha ido cada mes</h2><Columnas alto={240} datos={d as unknown as ({ mes: string } & Record<string, number>)[]} series={[{ clave: 'total', nombre: 'Tiene menos debe', color: 3 }]} />
        <p className="suave">Se calcula con sus saldos de hoy y lo que ha registrado. Cuenta las cuentas a las que les lleva saldo.</p></div>}
    </section>
  );
}
