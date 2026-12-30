// Listas de compras: en qué pasillo va cada cosa y cómo leer lo que la persona escribe.
export const SECCIONES = ['Frutas y verduras', 'Carnes y pescado', 'Lácteos y huevos', 'Panadería', 'Abarrotes', 'Bebidas', 'Congelados', 'Snacks y dulces', 'Limpieza', 'Cuidado personal', 'Bebé', 'Mascotas', 'Farmacia', 'Otros'] as const;
export type Seccion = (typeof SECCIONES)[number];
export const UNIDADES = ['', 'kg', 'g', 'litro', 'ml', 'paquete', 'caja', 'bolsa', 'lata', 'botella', 'docena', 'rollo'] as const;

const llano = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Gana la palabra que aparece antes: «jugo de naranja» es bebida, no fruta. */
const PALABRAS: [Seccion, string][] = [
  ['Mascotas', 'perro gato mascota concentrado arena dog cat'],
  ['Bebé', 'panal panales bebe formula biberon chupon'],
  ['Farmacia', 'acetaminofen ibuprofeno vitamina vitaminas alcohol curitas suero medicina pastillas gasa antigripal'],
  ['Congelados', 'congelado congelada congelados congeladas helado helados hielo nuggets'],
  ['Cuidado personal', 'shampoo champu acondicionador desodorante cepillo dental hilo enjuague crema gel toallas sanitarias rasuradora afeitar bloqueador locion cotonetes jabon'],
  ['Limpieza', 'detergente cloro desinfectante lavaplatos suavizante escoba palo limpiador esponja esponjas basura servilletas servilleta higienico toalla lavar limpiavidrios insecticida fosforos candela candelas aluminio adhesivo ambientador'],
  ['Bebidas', 'agua gaseosa refresco jugo jugos cerveza vino coca te limonada energizante hidratante licor ron'],
  ['Snacks y dulces', 'galleta galletas tostadas chocolate chocolates confites snack snacks palomitas mani nachos barra barras chicle postre gelatina tortillitas'],
  ['Panadería', 'pan bollo baguette tortilla tortillas queque reposteria empanada empanadas empanizador'],
  ['Lácteos y huevos', 'leche queso natilla yogurt yogur mantequilla huevo huevos crema dulce margarina requeson'],
  ['Carnes y pescado', 'carne pollo cerdo res pescado tilapia salmon camaron camarones chuleta chuletas bistec molida jamon salchicha salchichas salchichon mortadela chorizo tocineta costilla costillas pechuga muslo muslos lomo embutidos'],
  ['Frutas y verduras', 'tomate tomates cebolla cebollas ajo papa papas zanahoria zanahorias lechuga repollo culantro apio chile chiles pepino pepinos brocoli coliflor vainica vainicas chayote chayotes ayote yuca camote platano platanos banano bananos manzana manzanas naranja naranjas limon limones pina papaya sandia melon mango mangos uvas fresas aguacate aguacates espinaca remolacha elote elotes rabano hongos perejil fruta frutas verdura verduras jengibre mora moras pera peras guineo maracuya'],
  ['Abarrotes', 'arroz frijol frijoles azucar sal aceite cafe pasta pastas espagueti macarrones atun sardina salsa mayonesa mostaza ketchup vinagre harina avena cereal cereales sopa sopas consome maiz garbanzos lentejas especias achiote oregano pimienta miel jalea mermelada maicena levadura polvo tomatina leche condensada lizano granola'],
];
const DE = new Map(PALABRAS.toReversed().flatMap(([s, p]) => p.split(' ').map((x) => [x, s] as const)));
/** Expresiones donde las palabras sueltas engañan. */
const FRASES: [RegExp, Seccion][] = [[/^papas? (tostada|frita)/, 'Snacks y dulces'], [/papel (higienico|toalla|aluminio)|jabon (de |en )?(lavar|ropa|platos|polvo|loza)|bolsas? (de |para )?basura/, 'Limpieza'], [/pasta (de )?dient|pasta dental|crema (de )?(manos|corporal|dental|afeitar)|toallas? (sanitari|femenin|humeda)/, 'Cuidado personal'], [/salsa|pasta de tomate/, 'Abarrotes'], [/leche (condensada|evaporada|en polvo)|sopa|consome/, 'Abarrotes'], [/pan (molido|rallado)|chile en polvo|ajo en polvo/, 'Abarrotes'], [/crema dulce/, 'Lácteos y huevos'], [/te (frio|helado)/, 'Bebidas']];
export function seccionDe(nombre: string): Seccion {
  const t = llano(nombre);
  const frase = FRASES.find(([r]) => r.test(t));
  if (frase) return frase[1];
  if (/^te( |$)/.test(t)) return 'Abarrotes';
  for (const palabra of t.split(' ')) { const s = DE.get(palabra); if (s) return s; }
  return 'Otros';
}

const UNIDAD: Record<string, string> = { kg: 'kg', kilo: 'kg', kilos: 'kg', k: 'kg', g: 'g', gr: 'g', gramos: 'g', litro: 'litro', litros: 'litro', l: 'litro', lt: 'litro', ml: 'ml', paquete: 'paquete', paquetes: 'paquete', paq: 'paquete', caja: 'caja', cajas: 'caja', bolsa: 'bolsa', bolsas: 'bolsa', lata: 'lata', latas: 'lata', botella: 'botella', botellas: 'botella', docena: 'docena', docenas: 'docena', rollo: 'rollo', rollos: 'rollo' };
export interface Renglon { nombre: string; cantidad: number; unidad: string }
/** «2 kg de arroz», «leche x6», «½ sandía» o solo «pan». */
export function leerRenglon(texto: string): Renglon | null {
  let t = texto.replace(/^[\s\-*•·✓☐☑[\]]+/, '').replace(/\s+/g, ' ').trim().replace(/^½ ?/, '0,5 ').replace(/^¼ ?/, '0,25 ').replace(/^medi[oa] /i, '0,5 ');
  let cantidad = 1, unidad = '';
  const numero = (x: string) => { const n = Number(x.replace(',', '.')); return n > 0 && n <= 1000 ? n : 0; };
  const antes = t.match(/^(\d+(?:[.,]\d+)?) ?(?:x )?(?:([a-zA-Z]+)\.? )?(.+)$/);
  const despues = t.match(/^(.+?) ?[xX×] ?(\d+(?:[.,]\d+)?)$/);
  if (despues && numero(despues[2]!)) { t = despues[1]!; cantidad = numero(despues[2]!); }
  else if (antes && numero(antes[1]!)) {
    const u = antes[2] && UNIDAD[antes[2].toLowerCase()];
    cantidad = numero(antes[1]!);
    unidad = u || '';
    t = u ? antes[3]! : [antes[2], antes[3]].filter(Boolean).join(' ');
  }
  t = t.replace(/^de /i, '').trim().slice(0, 80);
  return /\p{L}/u.test(t) ? { nombre: t.charAt(0).toUpperCase() + t.slice(1), cantidad, unidad } : null;
}
export function leerRenglones(texto: string): Renglon[] {
  const r: Renglon[] = [];
  for (const parte of texto.split(/[\n;]+|,(?!\d)/)) {
    // «Arroz, 2 kg»: la cantidad es de lo que se dijo antes.
    const suelta = parte.trim().match(/^(\d+(?:[.,]\d+)?) ?([a-zA-Z]*)\.?$/);
    const ultimo = r.at(-1);
    if (suelta) { const n = Number(suelta[1]!.replace(',', '.')), u = suelta[2] ? UNIDAD[suelta[2].toLowerCase()] : ''; if (ultimo && u !== undefined && n > 0 && n <= 1000) { ultimo.cantidad = n; ultimo.unidad = u; } continue; }
    const x = leerRenglon(parte);
    if (x) r.push(x);
  }
  return r;
}
export const mismoArticulo = (a: string, b: string): boolean => llano(a) === llano(b);
