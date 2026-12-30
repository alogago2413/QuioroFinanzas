import { useState } from 'react';
import { Link } from 'react-router';
import { CalendarRange, HandCoins, Handshake, House, Landmark, PiggyBank, ReceiptText, Scale, ShoppingBasket, Smartphone, Sparkles, type LucideIcon } from 'lucide-react';
import { Ventana } from './base.tsx';

interface Paso { titulo: string; que: string; puntos: string[]; iconos: LucideIcon[]; color: number }
const PASOS: Paso[] = [
  { titulo: 'Le damos la bienvenida a Quioro', que: 'Aquí ve cuánto entra, cuánto sale y cuánto le queda. En un minuto le mostramos qué hace cada parte.', puntos: [], iconos: [Sparkles], color: 6 },
  { titulo: 'Resumen', que: 'La primera pantalla le dice cómo va el mes.', puntos: ['Avisa lo que no ha pagado, los ahorros atrasados y quién le debe.', 'Muestra lo que sigue por pagar y por recibir.'], iconos: [House], color: 1 },
  { titulo: 'Anotar lo que paga o recibe', que: 'Con el botón + anota un gasto, un ingreso o una transferencia desde cualquier pantalla.', puntos: ['Cada uno se ve en su tarjeta, en su cuenta y en el presupuesto al que lo cargue.', 'Desde un iPhone, las compras con Apple Pay pueden llegar solas y usted las aprueba.'], iconos: [ReceiptText, Smartphone], color: 2 },
  { titulo: 'Presupuesto del mes', que: 'Es el plan: lo que espera recibir, pagar y ahorrar.', puntos: ['Se arma con sus ingresos fijos, gastos fijos, ahorros y deudas.', 'Conforme paga, ve cuánto le queda en cada cosa y en cada quincena, semana o como le paguen.'], iconos: [CalendarRange], color: 3 },
  { titulo: 'Cuentas, tarjetas y salarios', que: 'Para saber dónde está el dinero y de dónde viene.', puntos: ['Registre sus cuentas y tarjetas solo con los últimos cuatro dígitos.', 'En Salarios se calculan las deducciones, lo que recibe en cada pago y el aguinaldo.'], iconos: [Landmark, HandCoins], color: 6 },
  { titulo: 'Ahorros, deudas y dinero prestado', que: 'Lo que guarda, lo que debe y lo que le deben.', puntos: ['Las deudas se agrupan por lugar. Si se las rebajan del salario, el pago se anota solo.', 'A quien le debe le puede enviar comprobantes y recordatorios.'], iconos: [PiggyBank, Scale, Handshake], color: 7 },
  { titulo: 'Listas de compras', que: 'Ármela en casa y márquela en la tienda.', puntos: ['Anote cuánto costó y dónde compró cada cosa.', 'Al terminar queda registrada como gasto, y la puede compartir en PDF.'], iconos: [ShoppingBasket], color: 4 },
];
const INICIO: [string, string, string][] = [
  ['/cuenta', 'Diga cada cuánto le pagan', 'Semanal, bisemanal, quincenal o mensual: así se divide su mes.'], ['/cuentas', 'Agregue sus cuentas', 'Y las tarjetas con las que paga.'], ['/catalogos/ingresos', 'Ponga sus ingresos fijos', 'El salario u otro dinero que recibe siempre.'],
  ['/catalogos/gastos', 'Ponga sus gastos fijos', 'Alquiler, recibos, suscripciones, marchamo. Mensuales, anuales o cada varios meses.'], ['/plan', 'Cree el presupuesto del mes', 'Se arma solo con lo anterior.'],
];

/** Qué hace cada parte del sistema. Se abre la primera vez y se puede repetir desde Mi perfil. */
export function Recorrido({ cerrar }: { cerrar: () => void }) {
  const [n, setN] = useState(0);
  const paso = PASOS[n];
  return (
    <Ventana titulo={paso ? `Conozca Quioro, ${n + 1} de ${PASOS.length + 1}` : 'Por dónde empezar'} cerrar={cerrar}>
      <div className="cuerpo recorrido" aria-live="polite">
        {paso ? <>
          <div className="recorrido-dibujo" data-color={paso.color} aria-hidden>{paso.iconos.map((I, i) => <span key={i}><I size={34} strokeWidth={1.7} /></span>)}</div>
          <h3>{paso.titulo}</h3><p>{paso.que}</p>
          {paso.puntos.length > 0 && <ul>{paso.puntos.map((t) => <li key={t}>{t}</li>)}</ul>}
        </> : <><p>Estos cinco pasos dejan el sistema listo. Puede hacerlos en el orden que quiera.</p>
          <ol className="recorrido-pasos">{INICIO.map(([ruta, t, x], i) => <li key={ruta}><Link to={ruta} onClick={cerrar}><span className="cuota-n" aria-hidden>{i + 1}</span><span><b>{t}</b><small>{x}</small></span></Link></li>)}</ol></>}
        <div className="recorrido-puntos" aria-hidden>{[...PASOS, null].map((_, i) => <span key={i} data-activo={i === n || undefined} />)}</div>
      </div>
      <footer>
        {n > 0 ? <button type="button" className="boton" onClick={() => setN(n - 1)}>Atrás</button> : <button type="button" className="boton" onClick={cerrar}>Omitir</button>}
        <button type="button" className="boton primario" onClick={() => (paso ? setN(n + 1) : cerrar())}>{!paso ? 'Listo' : n === 0 ? 'Empezar' : 'Siguiente'}</button>
      </footer>
    </Ventana>
  );
}
