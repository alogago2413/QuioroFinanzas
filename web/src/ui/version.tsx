declare const __VERSION__: string; // la pone Vite desde package.json al compilar
export const Version = () => <p className="version">Quioro Finanzas, versión {__VERSION__}</p>;
