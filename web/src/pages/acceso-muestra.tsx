/** Muestra del sistema en la entrada: cifras de ejemplo, no datos de nadie. */
const DATOS = [['Ingresos', '₡1 010 000'], ['Gastos', '₡701 200'], ['Ahorros', '₡55 000']] as const;
export const Muestra = () => (
  <div className="muestra">
    <header><span>Le quedará al cierre del mes</span><small>Ejemplo</small></header>
    <b><i>₡</i>638 250,00</b>
    <svg viewBox="0 0 520 150" preserveAspectRatio="none"><defs><linearGradient id="fondo" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#0b7a75" stopOpacity=".22" /><stop offset="1" stopColor="#0b7a75" stopOpacity="0" /></linearGradient></defs><path className="guia" d="M0 30H520M0 75H520M0 120H520" /><path fill="url(#fondo)" d="M0 118C50 112 80 88 130 92S210 104 260 74S350 60 400 44S480 26 520 18V150H0Z" /><path className="trazo" d="M0 118C50 112 80 88 130 92S210 104 260 74S350 60 400 44S480 26 520 18" /></svg>
    <dl>{DATOS.map(([t, v]) => <div key={t}><dt>{t}</dt><dd>{v}</dd></div>)}</dl>
  </div>
);
