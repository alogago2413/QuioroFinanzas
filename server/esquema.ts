// Migraciones en orden. Nunca edite una ya publicada: agregue otra al final.
const dueno = 'user_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE';

export const MIGRACIONES: string[][] = [[
  `CREATE TABLE usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT, correo TEXT NOT NULL UNIQUE, nombre TEXT NOT NULL,
    clave_hash TEXT, rol TEXT NOT NULL DEFAULT 'usuario' CHECK (rol IN ('usuario','superadmin')),
    estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','activo','bloqueado')),
    creado TEXT NOT NULL, ultimo_ingreso TEXT)`,
  `CREATE TABLE sesiones (
    token_hash TEXT PRIMARY KEY, ${dueno}, creada TEXT NOT NULL, vence INTEGER NOT NULL, equipo TEXT NOT NULL DEFAULT '')`,
  'CREATE INDEX ix_sesiones_user ON sesiones(user_id)',
  `CREATE TABLE enlaces_clave (token_hash TEXT PRIMARY KEY, ${dueno}, vence INTEGER NOT NULL)`,
  `CREATE TABLE tokens_api (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, nombre TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
    pista TEXT NOT NULL, creado TEXT NOT NULL, ultimo_uso TEXT, usos INTEGER NOT NULL DEFAULT 0)`,
  'CREATE TABLE limites (clave TEXT PRIMARY KEY, cuenta INTEGER NOT NULL, vence INTEGER NOT NULL)',
  `CREATE TABLE auditoria (
    id INTEGER PRIMARY KEY AUTOINCREMENT, fecha TEXT NOT NULL, actor TEXT NOT NULL, accion TEXT NOT NULL, detalle TEXT NOT NULL DEFAULT '')`,
  'CREATE TABLE ajustes_sistema (clave TEXT PRIMARY KEY, valor TEXT NOT NULL)',
  'CREATE TABLE tasas (moneda TEXT PRIMARY KEY, colones REAL NOT NULL, fecha TEXT NOT NULL, consultada TEXT NOT NULL)',
  `CREATE TABLE ajustes_usuario (${dueno}, clave TEXT NOT NULL, valor TEXT NOT NULL, PRIMARY KEY (user_id, clave))`,

  `CREATE TABLE categorias (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, nombre TEXT NOT NULL, icono TEXT NOT NULL DEFAULT 'etiqueta',
    color INTEGER NOT NULL DEFAULT 0, activo INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE cuentas (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, nombre TEXT NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('credito','debito','cuenta','efectivo','sinpe')),
    institucion TEXT NOT NULL DEFAULT '', ultimos4 TEXT NOT NULL DEFAULT '', alias_wallet TEXT NOT NULL DEFAULT '',
    alias_norm TEXT NOT NULL DEFAULT '', color INTEGER NOT NULL DEFAULT 1, limite INTEGER NOT NULL DEFAULT 0,
    dia_corte INTEGER NOT NULL DEFAULT 0, dia_pago INTEGER NOT NULL DEFAULT 0, activo INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE ingresos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, nombre TEXT NOT NULL, fuente TEXT NOT NULL DEFAULT '',
    monto INTEGER NOT NULL, quincena INTEGER NOT NULL DEFAULT 1, dia INTEGER NOT NULL DEFAULT 15,
    desde TEXT NOT NULL, hasta TEXT, activo INTEGER NOT NULL DEFAULT 1, nota TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE gastos_fijos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, nombre TEXT NOT NULL, categoria_id INTEGER REFERENCES categorias(id),
    sobre INTEGER NOT NULL DEFAULT 0, monto INTEGER NOT NULL, quincena INTEGER NOT NULL DEFAULT 1, dia INTEGER NOT NULL DEFAULT 1,
    monto2 INTEGER NOT NULL DEFAULT 0, dia2 INTEGER NOT NULL DEFAULT 0, activo INTEGER NOT NULL DEFAULT 1, nota TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE deudas (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, nombre TEXT NOT NULL, acreedor TEXT NOT NULL DEFAULT '',
    moneda TEXT NOT NULL DEFAULT 'CRC', monto_inicial INTEGER NOT NULL, saldo INTEGER NOT NULL, tasa REAL NOT NULL DEFAULT 0,
    cuota INTEGER NOT NULL DEFAULT 0, dia INTEGER NOT NULL DEFAULT 1, inicio TEXT NOT NULL,
    en_presupuesto INTEGER NOT NULL DEFAULT 1, activo INTEGER NOT NULL DEFAULT 1, nota TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE ahorros (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, nombre TEXT NOT NULL, meta INTEGER NOT NULL DEFAULT 0, inicial INTEGER NOT NULL DEFAULT 0,
    cuota INTEGER NOT NULL DEFAULT 0, frecuencia TEXT NOT NULL DEFAULT 'mensual' CHECK (frecuencia IN ('mensual','quincenal','semanal')),
    dia1 INTEGER NOT NULL DEFAULT 14, dia2 INTEGER NOT NULL DEFAULT 28, inicio TEXT NOT NULL, fin TEXT NOT NULL,
    color INTEGER NOT NULL DEFAULT 3, activo INTEGER NOT NULL DEFAULT 1, nota TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE fondos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, nombre TEXT NOT NULL, lugar TEXT NOT NULL DEFAULT '',
    moneda TEXT NOT NULL DEFAULT 'CRC', color INTEGER NOT NULL DEFAULT 4, activo INTEGER NOT NULL DEFAULT 1, nota TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE fondo_movimientos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, fondo_id INTEGER NOT NULL REFERENCES fondos(id) ON DELETE CASCADE,
    fecha TEXT NOT NULL, monto INTEGER NOT NULL, categoria_id INTEGER REFERENCES categorias(id), nota TEXT NOT NULL DEFAULT '')`,
  'CREATE INDEX ix_fondo_mov ON fondo_movimientos(user_id, fondo_id, fecha)',

  `CREATE TABLE meses (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, mes TEXT NOT NULL, cerrado INTEGER NOT NULL DEFAULT 0,
    nota TEXT NOT NULL DEFAULT '', UNIQUE (user_id, mes))`,
  `CREATE TABLE partidas (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, mes TEXT NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('ingreso','gasto','ahorro','deuda')), ref_id INTEGER, sobre INTEGER NOT NULL DEFAULT 0,
    nombre TEXT NOT NULL, categoria_id INTEGER REFERENCES categorias(id), planeado INTEGER NOT NULL,
    quincena INTEGER NOT NULL DEFAULT 1, dia INTEGER NOT NULL DEFAULT 1, hecho INTEGER NOT NULL DEFAULT 0)`,
  'CREATE INDEX ix_partidas_mes ON partidas(user_id, mes)',
  `CREATE TABLE movimientos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, tipo TEXT NOT NULL CHECK (tipo IN ('gasto','ingreso','transferencia')),
    fecha TEXT NOT NULL, hora TEXT NOT NULL DEFAULT '', mes TEXT NOT NULL, monto INTEGER NOT NULL CHECK (monto > 0),
    moneda TEXT NOT NULL DEFAULT 'CRC', monto_crc INTEGER NOT NULL, cuenta_id INTEGER REFERENCES cuentas(id),
    categoria_id INTEGER REFERENCES categorias(id), comercio TEXT NOT NULL DEFAULT '', nota TEXT NOT NULL DEFAULT '',
    origen TEXT NOT NULL DEFAULT 'manual' CHECK (origen IN ('manual','atajo','presupuesto','importado')),
    id_externo TEXT, partida_id INTEGER REFERENCES partidas(id), en_presupuesto INTEGER NOT NULL DEFAULT 1,
    revisado INTEGER NOT NULL DEFAULT 1, creado TEXT NOT NULL)`,
  'CREATE INDEX ix_mov_fecha ON movimientos(user_id, fecha DESC, id DESC)',
  'CREATE INDEX ix_mov_mes ON movimientos(user_id, mes)',
  'CREATE INDEX ix_mov_cuenta ON movimientos(user_id, cuenta_id, fecha)',
  'CREATE INDEX ix_mov_partida ON movimientos(partida_id) WHERE partida_id IS NOT NULL',
  'CREATE UNIQUE INDEX ux_mov_externo ON movimientos(user_id, id_externo) WHERE id_externo IS NOT NULL',
  `CREATE TABLE reglas_comercio (
    ${dueno}, comercio_norm TEXT NOT NULL, categoria_id INTEGER NOT NULL REFERENCES categorias(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, comercio_norm))`,
  `CREATE TABLE ahorro_movimientos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, ahorro_id INTEGER NOT NULL REFERENCES ahorros(id) ON DELETE CASCADE,
    fecha TEXT NOT NULL, monto INTEGER NOT NULL, fecha_cuota TEXT, partida_id INTEGER REFERENCES partidas(id), nota TEXT NOT NULL DEFAULT '')`,
  'CREATE INDEX ix_ahorro_mov ON ahorro_movimientos(user_id, ahorro_id, fecha)',
  `CREATE TABLE deuda_pagos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, deuda_id INTEGER NOT NULL REFERENCES deudas(id) ON DELETE CASCADE,
    fecha TEXT NOT NULL, monto INTEGER NOT NULL, interes INTEGER NOT NULL DEFAULT 0, capital INTEGER NOT NULL DEFAULT 0,
    movimiento_id INTEGER REFERENCES movimientos(id), nota TEXT NOT NULL DEFAULT '')`,
  'CREATE INDEX ix_deuda_pagos ON deuda_pagos(user_id, deuda_id, fecha)',

  `CREATE TABLE rubros (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, nombre TEXT NOT NULL, clase TEXT NOT NULL CHECK (clase IN ('ingreso','deduccion')),
    calculo TEXT NOT NULL CHECK (calculo IN ('porcentaje','fijo')), valor REAL NOT NULL DEFAULT 0, de_ley INTEGER NOT NULL DEFAULT 0,
    es_base INTEGER NOT NULL DEFAULT 0, orden INTEGER NOT NULL DEFAULT 100, activo INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE salarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, anio INTEGER NOT NULL, mes INTEGER NOT NULL, fecha_pago TEXT NOT NULL,
    bruto INTEGER NOT NULL, de_ley INTEGER NOT NULL, voluntarias INTEGER NOT NULL, renta INTEGER NOT NULL DEFAULT 0, neto INTEGER NOT NULL,
    primera INTEGER NOT NULL, segunda INTEGER NOT NULL, componentes TEXT NOT NULL, entrada TEXT, nota TEXT NOT NULL DEFAULT '')`,
  'CREATE INDEX ix_salarios ON salarios(user_id, anio, mes)',
], [
  // Dinero con el que se empieza el mes.
  'ALTER TABLE meses ADD COLUMN inicial INTEGER NOT NULL DEFAULT 0',
], [
  // Saldo por cuenta: lo que había al declararlo (saldo_ref) más lo registrado después (id mayor que saldo_mov).
  'ALTER TABLE cuentas ADD COLUMN saldo_ref INTEGER',
  "ALTER TABLE cuentas ADD COLUMN saldo_fecha TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE cuentas ADD COLUMN saldo_mov INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE movimientos ADD COLUMN cuenta_destino_id INTEGER REFERENCES cuentas(id)',
  'CREATE INDEX ix_mov_destino ON movimientos(cuenta_destino_id) WHERE cuenta_destino_id IS NOT NULL',
  // Lo que llegó desde Wallet, incluso lo que no se pudo registrar.
  `CREATE TABLE recepciones (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, creado TEXT NOT NULL, ok INTEGER NOT NULL, detalle TEXT NOT NULL,
    comercio TEXT NOT NULL DEFAULT '', tarjeta TEXT NOT NULL DEFAULT '', monto TEXT NOT NULL DEFAULT '')`,
  'CREATE INDEX ix_recepciones ON recepciones(user_id, id)',
], [
  // Listas de compras. `cerrada` vacía = todavía sin pagar; `propio` = el gasto lo creó la lista.
  `CREATE TABLE listas (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, nombre TEXT NOT NULL, partida_id INTEGER REFERENCES partidas(id) ON DELETE SET NULL,
    categoria_id INTEGER REFERENCES categorias(id) ON DELETE SET NULL, creada TEXT NOT NULL, cerrada TEXT NOT NULL DEFAULT '',
    total INTEGER NOT NULL DEFAULT 0, movimiento_id INTEGER REFERENCES movimientos(id) ON DELETE SET NULL, propio INTEGER NOT NULL DEFAULT 0)`,
  'CREATE INDEX ix_listas ON listas(user_id, id)',
  `CREATE TABLE lista_articulos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, lista_id INTEGER NOT NULL REFERENCES listas(id) ON DELETE CASCADE, nombre TEXT NOT NULL,
    cantidad REAL NOT NULL DEFAULT 1, precio INTEGER NOT NULL DEFAULT 0, en_canasto INTEGER NOT NULL DEFAULT 0)`,
  'CREATE INDEX ix_lista_articulos ON lista_articulos(lista_id)',
  // El efectivo es una forma de pago que siempre existe, no una cuenta con saldo.
  "UPDATE cuentas SET activo = 1, saldo_ref = NULL WHERE tipo = 'efectivo'",
  `INSERT INTO cuentas (user_id, nombre, tipo, color) SELECT u.id, 'Efectivo', 'efectivo', 3 FROM usuarios u
    WHERE EXISTS (SELECT 1 FROM categorias c WHERE c.user_id = u.id) AND NOT EXISTS (SELECT 1 FROM cuentas x WHERE x.user_id = u.id AND x.tipo = 'efectivo')`,
], [
  // Avisos de pago ya enviados, para no repetirlos.
  `CREATE TABLE recordatorios (${dueno}, clave TEXT NOT NULL, enviado TEXT NOT NULL, PRIMARY KEY (user_id, clave))`,
], [
  // Lo que manda Apple Wallet espera aquí hasta que la persona lo aprueba o lo rechaza.
  `CREATE TABLE compras_wallet (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, tipo TEXT NOT NULL DEFAULT 'gasto' CHECK (tipo IN ('gasto','ingreso')),
    fecha TEXT NOT NULL, hora TEXT NOT NULL DEFAULT '', monto INTEGER NOT NULL CHECK (monto > 0), moneda TEXT NOT NULL DEFAULT 'CRC',
    cuenta_id INTEGER REFERENCES cuentas(id) ON DELETE SET NULL, categoria_id INTEGER REFERENCES categorias(id) ON DELETE SET NULL,
    comercio TEXT NOT NULL DEFAULT '', id_externo TEXT, estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','aprobada','rechazada')),
    movimiento_id INTEGER REFERENCES movimientos(id) ON DELETE SET NULL, creado TEXT NOT NULL)`,
  'CREATE INDEX ix_compras_wallet ON compras_wallet(user_id, estado, fecha)',
  'CREATE UNIQUE INDEX ux_compras_externo ON compras_wallet(user_id, id_externo) WHERE id_externo IS NOT NULL',
  `INSERT INTO compras_wallet (user_id, tipo, fecha, hora, monto, moneda, cuenta_id, categoria_id, comercio, id_externo, creado)
    SELECT user_id, tipo, fecha, hora, monto, moneda, cuenta_id, categoria_id, comercio, id_externo, creado FROM movimientos
    WHERE revisado = 0 AND origen = 'atajo' AND tipo <> 'transferencia' AND partida_id IS NULL`,
  "DELETE FROM movimientos WHERE revisado = 0 AND origen = 'atajo' AND tipo <> 'transferencia' AND partida_id IS NULL",
  // Mes del presupuesto al que se carga la lista. Vacío = no se asigna a ninguno.
  "ALTER TABLE listas ADD COLUMN mes TEXT NOT NULL DEFAULT ''",
  // Lo que de verdad costó el artículo al comprarlo; vacío mientras solo sea un estimado.
  'ALTER TABLE lista_articulos ADD COLUMN costo INTEGER',
  "UPDATE listas SET mes = COALESCE((SELECT mes FROM partidas WHERE partidas.id = listas.partida_id), '')",
  // Cada persona decide qué monedas usa y a cuánto. Quien ya usaba Quioro sigue con dólar y euro de Hacienda.
  `CREATE TABLE tasas_usuario (${dueno}, moneda TEXT NOT NULL, colones REAL NOT NULL DEFAULT 0, automatica INTEGER NOT NULL DEFAULT 0,
    fecha TEXT NOT NULL, PRIMARY KEY (user_id, moneda))`,
  `INSERT INTO tasas_usuario (user_id, moneda, automatica, fecha) SELECT u.id, m.moneda, 1, '' FROM usuarios u, (SELECT 'USD' moneda UNION ALL SELECT 'EUR') m
    WHERE EXISTS (SELECT 1 FROM cuentas x WHERE x.user_id = u.id)`,
], [
  // Toda moneda tiene compra y venta. De Hacienda solo se toma el dólar; quien seguía el euro conserva el último valor como propio.
  'ALTER TABLE tasas RENAME COLUMN colones TO compra',
  'ALTER TABLE tasas ADD COLUMN venta REAL NOT NULL DEFAULT 0',
  "UPDATE tasas SET venta = compra, consultada = '2000-01-01T00:00:00.000Z'",
  'ALTER TABLE tasas_usuario RENAME COLUMN colones TO compra',
  'ALTER TABLE tasas_usuario ADD COLUMN venta REAL NOT NULL DEFAULT 0',
  'UPDATE tasas_usuario SET venta = compra',
  `UPDATE tasas_usuario SET automatica = 0, compra = COALESCE((SELECT t.compra FROM tasas t WHERE t.moneda = tasas_usuario.moneda), 0),
    venta = COALESCE((SELECT t.venta FROM tasas t WHERE t.moneda = tasas_usuario.moneda), 0),
    fecha = COALESCE((SELECT t.fecha FROM tasas t WHERE t.moneda = tasas_usuario.moneda), '') WHERE automatica = 1 AND moneda <> 'USD'`,
  "DELETE FROM tasas WHERE moneda <> 'USD'",
  // Dinero prestado: a quién, en qué condiciones y lo que ha ido pagando. Interés, mora y saldo se calculan siempre desde los abonos.
  `CREATE TABLE deudores (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, nombre TEXT NOT NULL, cedula TEXT NOT NULL DEFAULT '', correo TEXT NOT NULL DEFAULT '',
    telefono TEXT NOT NULL DEFAULT '', direccion TEXT NOT NULL DEFAULT '', estado_civil TEXT NOT NULL DEFAULT '', ocupacion TEXT NOT NULL DEFAULT '',
    nota TEXT NOT NULL DEFAULT '', activo INTEGER NOT NULL DEFAULT 1)`,
  'CREATE INDEX ix_deudores ON deudores(user_id)',
  // plan_desde: día desde el que rige la forma de pago. Se define por cantidad de cuotas o por monto de la cuota; la otra queda en 0.
  `CREATE TABLE prestamos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, deudor_id INTEGER NOT NULL REFERENCES deudores(id), concepto TEXT NOT NULL, moneda TEXT NOT NULL DEFAULT 'CRC',
    monto INTEGER NOT NULL CHECK (monto > 0), tasa REAL NOT NULL DEFAULT 0, tasa_mora REAL NOT NULL DEFAULT 0, inicio TEXT NOT NULL,
    forma TEXT NOT NULL DEFAULT 'libre' CHECK (forma IN ('libre','unico','semanal','quincenal','mensual','dias')),
    plan_desde TEXT NOT NULL, primera TEXT NOT NULL DEFAULT '', cuotas INTEGER NOT NULL DEFAULT 0, cuota INTEGER NOT NULL DEFAULT 0,
    dia1 INTEGER NOT NULL DEFAULT 15, dia2 INTEGER NOT NULL DEFAULT 30, cada INTEGER NOT NULL DEFAULT 0,
    recordar INTEGER NOT NULL DEFAULT 0, dias_aviso INTEGER NOT NULL DEFAULT 2, insistir INTEGER NOT NULL DEFAULT 7,
    activo INTEGER NOT NULL DEFAULT 1, nota TEXT NOT NULL DEFAULT '', id_externo TEXT)`,
  'CREATE INDEX ix_prestamos ON prestamos(user_id, deudor_id)',
  'CREATE UNIQUE INDEX ux_prestamos_externo ON prestamos(user_id, id_externo) WHERE id_externo IS NOT NULL',
  `CREATE TABLE prestamo_abonos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, prestamo_id INTEGER NOT NULL REFERENCES prestamos(id), fecha TEXT NOT NULL,
    monto INTEGER NOT NULL CHECK (monto > 0), medio TEXT NOT NULL DEFAULT '', nota TEXT NOT NULL DEFAULT '')`,
  'CREATE INDEX ix_prestamo_abonos ON prestamo_abonos(prestamo_id, fecha)',
  // Correos enviados a quien debe, para saber qué se le mandó y cuándo.
  `CREATE TABLE deudor_correos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, deudor_id INTEGER NOT NULL REFERENCES deudores(id), creado TEXT NOT NULL,
    tipo TEXT NOT NULL, asunto TEXT NOT NULL, para TEXT NOT NULL)`,
  'CREATE INDEX ix_deudor_correos ON deudor_correos(deudor_id, id)',
], [
  // Cuota que paga cada abono: NULL, la más vieja pendiente; 0, es un abono aparte.
  'ALTER TABLE prestamo_abonos ADD COLUMN cuota INTEGER',
  // Correos por confirmar. Con user_id, una cuenta que cambia de correo; sin él, una cuenta nueva que todavía no existe.
  `CREATE TABLE confirmaciones (
    token_hash TEXT PRIMARY KEY, user_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE, correo TEXT NOT NULL,
    nombre TEXT NOT NULL DEFAULT '', clave_hash TEXT, vence INTEGER NOT NULL)`,
  'CREATE INDEX ix_confirmaciones ON confirmaciones(correo)',
], [
  // Cuentas de banco y tarjetas son cosas distintas. banco_id: la cuenta a la que está ligada una tarjeta o un SINPE, si la hay.
  'ALTER TABLE cuentas ADD COLUMN banco_id INTEGER REFERENCES cuentas(id) ON DELETE SET NULL',
  "ALTER TABLE cuentas ADD COLUMN moneda TEXT NOT NULL DEFAULT 'CRC'",
  // Lo que se cobró o entró en la moneda de la cuenta. Solo se guarda si esa moneda no es ni la del movimiento ni el colón.
  'ALTER TABLE movimientos ADD COLUMN monto_cuenta INTEGER',
  'ALTER TABLE movimientos ADD COLUMN monto_destino INTEGER',
  // Lo que mandó Wallet tal cual, para revisarlo antes de aprobar.
  "ALTER TABLE compras_wallet ADD COLUMN tarjeta TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE compras_wallet ADD COLUMN monto_texto TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE compras_wallet ADD COLUMN moneda_indicada INTEGER NOT NULL DEFAULT 1',
  // 0: la persona no sabe la tasa; lleva la deuda con el saldo que va viendo.
  'ALTER TABLE deudas ADD COLUMN tasa_sabida INTEGER NOT NULL DEFAULT 1',
], [
  // Deudas que se rebajan del salario: salen en la colilla y cada salario anota su pago.
  'ALTER TABLE deudas ADD COLUMN en_planilla INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE deuda_pagos ADD COLUMN salario_id INTEGER REFERENCES salarios(id)',
  'CREATE INDEX ix_deuda_pagos_salario ON deuda_pagos(salario_id) WHERE salario_id IS NOT NULL',
  // Dónde se compró (la lista completa o un artículo) y el mes al que pertenece la lista, tenga o no presupuesto.
  "ALTER TABLE listas ADD COLUMN lugar TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE listas ADD COLUMN periodo TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE lista_articulos ADD COLUMN lugar TEXT NOT NULL DEFAULT ''",
  "UPDATE listas SET periodo = CASE WHEN mes <> '' THEN mes WHEN cerrada <> '' THEN substr(cerrada, 1, 7) ELSE substr(creada, 1, 7) END",
  "UPDATE listas SET lugar = COALESCE((SELECT m.comercio FROM movimientos m WHERE m.id = listas.movimiento_id AND m.comercio <> listas.nombre), '') WHERE movimiento_id IS NOT NULL",
], [
  // Póliza u otro cargo que va dentro de la cuota y no baja la deuda.
  'ALTER TABLE deudas ADD COLUMN cargo INTEGER NOT NULL DEFAULT 0',
  // 1: el interés se calcula por los días del mes; 0: es igual todos los meses (tasa anual / 12).
  'ALTER TABLE deudas ADD COLUMN por_dias INTEGER NOT NULL DEFAULT 0',
], [
  // Lo que la persona se propone abonar cada mes aparte de la cuota, y los pagos que fueron abonos extraordinarios.
  'ALTER TABLE deudas ADD COLUMN extra INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE deuda_pagos ADD COLUMN extra INTEGER NOT NULL DEFAULT 0',
], [
  // Lo que se repite en cada día de pago, según cómo le pagan a la persona: una línea por quincena, bisemana o semana.
  'ALTER TABLE ingresos ADD COLUMN cada_pago INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE gastos_fijos ADD COLUMN cada_pago INTEGER NOT NULL DEFAULT 0',
  // Un ahorro por semanas puede ser cada una o cada dos.
  'ALTER TABLE ahorros ADD COLUMN semanas INTEGER NOT NULL DEFAULT 1',
], [
  // Cada intento de entrar al sistema, con o sin cuenta.
  `CREATE TABLE accesos (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE, correo TEXT NOT NULL, fecha TEXT NOT NULL,
    resultado TEXT NOT NULL, ip TEXT NOT NULL, lugar TEXT NOT NULL DEFAULT '', equipo TEXT NOT NULL DEFAULT '')`,
  'CREATE INDEX ix_accesos_fecha ON accesos(fecha)',
  'CREATE INDEX ix_accesos_user ON accesos(user_id)',
], [
  // Una persona puede trabajar en varias empresas. Cada una tiene sus rubros, sus ajustes de planilla y sus salarios.
  `CREATE TABLE empresas (id INTEGER PRIMARY KEY AUTOINCREMENT, ${dueno}, nombre TEXT NOT NULL, sector TEXT NOT NULL CHECK (sector IN ('publica','privada')),
    pension TEXT NOT NULL CHECK (pension IN ('jupema','ccss')), puesto TEXT NOT NULL DEFAULT '', activo INTEGER NOT NULL DEFAULT 1, ajustes TEXT NOT NULL DEFAULT '')`,
  'CREATE INDEX ix_empresas ON empresas(user_id)',
  ...['rubros', 'salarios', 'deudas', 'partidas'].map((t) => `ALTER TABLE ${t} ADD COLUMN empresa_id INTEGER REFERENCES empresas(id)`),
  // Lo que ya existía pasa a una primera empresa: el trabajo que la persona había indicado en su perfil.
  `INSERT INTO empresas (user_id, nombre, sector, pension, ajustes)
    SELECT u.id, COALESCE(NULLIF(TRIM(json_extract((SELECT valor FROM ajustes_usuario a WHERE a.user_id = u.id AND a.clave = 'prestamista'), '$.trabajo')), ''), 'Mi trabajo'), 'privada',
      CASE WHEN EXISTS (SELECT 1 FROM rubros r WHERE r.user_id = u.id AND r.nombre LIKE '%jupema%') THEN 'jupema' ELSE 'ccss' END,
      COALESCE((SELECT valor FROM ajustes_usuario a WHERE a.user_id = u.id AND a.clave = 'planilla'), '')
    FROM usuarios u WHERE EXISTS (SELECT 1 FROM salarios s WHERE s.user_id = u.id) OR EXISTS (SELECT 1 FROM rubros r WHERE r.user_id = u.id AND (r.es_base = 0 OR r.valor > 0))
      OR EXISTS (SELECT 1 FROM ajustes_usuario a WHERE a.user_id = u.id AND a.clave = 'prestamista' AND TRIM(COALESCE(json_extract(a.valor, '$.trabajo'), '')) <> '')`,
  `UPDATE empresas SET sector = 'publica' WHERE pension = 'jupema' OR nombre IN ('Universidad de Costa Rica (UCR)', 'Caja Costarricense de Seguro Social (CCSS)')
    OR (ajustes <> '' AND EXISTS (SELECT 1 FROM json_each(empresas.ajustes, '$.incentivos') i WHERE json_extract(i.value, '$.id') = 'salario_escolar' AND json_extract(i.value, '$.activo')))`,
  ...['rubros', 'salarios'].map((t) => `UPDATE ${t} SET empresa_id = (SELECT id FROM empresas e WHERE e.user_id = ${t}.user_id)`),
  'UPDATE deudas SET empresa_id = (SELECT id FROM empresas e WHERE e.user_id = deudas.user_id) WHERE en_planilla = 1',
  "UPDATE partidas SET empresa_id = (SELECT id FROM empresas e WHERE e.user_id = partidas.user_id) WHERE tipo = 'ingreso' AND nombre LIKE 'Salario%(planilla)'",
  'DELETE FROM rubros WHERE empresa_id IS NULL',
  "DELETE FROM ajustes_usuario WHERE clave = 'planilla'",
], [
  // Entra el régimen del Poder Judicial. La restricción anterior solo admitía dos: se cambia la columna y la aplicación valida los valores.
  "ALTER TABLE empresas ADD COLUMN regimen TEXT NOT NULL DEFAULT 'ccss'",
  'UPDATE empresas SET regimen = pension',
  'ALTER TABLE empresas DROP COLUMN pension',
  'ALTER TABLE empresas RENAME COLUMN regimen TO pension',
], [
  // Un gasto fijo puede pagarse cada 1, 2, 3, 6 o 12 meses. `desde` es un mes en que toca; los mensuales no lo usan.
  'ALTER TABLE gastos_fijos ADD COLUMN cada_meses INTEGER NOT NULL DEFAULT 1 CHECK (cada_meses IN (1,2,3,6,12))',
  "ALTER TABLE gastos_fijos ADD COLUMN desde TEXT NOT NULL DEFAULT ''",
], [
  // Un gasto o ingreso previsto solo para ese mes. No se copia a otros.
  'ALTER TABLE partidas ADD COLUMN extra INTEGER NOT NULL DEFAULT 0',
], [
  // En qué pasillo está, en qué se mide y un detalle como la marca. Sin pasillo, la aplicación lo deduce del nombre.
  "ALTER TABLE lista_articulos ADD COLUMN seccion TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE lista_articulos ADD COLUMN unidad TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE lista_articulos ADD COLUMN nota TEXT NOT NULL DEFAULT ''",
]];

/** Tablas con datos de la persona, en orden seguro para borrar. */
export const TABLAS_USUARIO = [
  'deudor_correos', 'prestamo_abonos', 'prestamos', 'deudores', 'compras_wallet', 'lista_articulos', 'listas', 'deuda_pagos', 'ahorro_movimientos', 'fondo_movimientos', 'reglas_comercio', 'recepciones', 'movimientos', 'partidas', 'meses',
  'ingresos', 'gastos_fijos', 'deudas', 'ahorros', 'fondos', 'salarios', 'rubros', 'empresas', 'cuentas', 'categorias', 'ajustes_usuario', 'recordatorios', 'tasas_usuario',
] as const;
export const TABLAS_ACCESO = ['confirmaciones', 'sesiones', 'enlaces_clave', 'tokens_api', 'accesos'] as const;
