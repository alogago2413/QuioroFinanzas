# Quioro Finanzas

Finanzas personales para varias personas: presupuesto mensual, cuentas con su saldo, compras por tarjeta desde el iPhone, salarios, ahorros, dinero guardado, dinero prestado, deudas y reportes. Cada persona ve solo lo suyo.

## Usarlo en este equipo

Requiere Node.js 24 o superior.

1. Abra `Iniciar Quioro.cmd` (o ejecute `npm ci`, `npm run build` y `npm start`).
2. La primera vez, la ventana muestra un enlace que termina en `/iniciar#…`. Ábralo y escriba su nombre, correo y contraseña. Esa cuenta es la de superadministrador: gestiona personas y no lleva finanzas. Desde ahí cree su cuenta personal.
3. Después entre siempre en <http://127.0.0.1:8780>.

El enlace inicial cambia en cada arranque y deja de existir al crear la cuenta.

| Comando | Para qué sirve |
| --- | --- |
| `npm run dev` | Desarrollo, con recarga automática en el puerto 5180 |
| `npm run demo` | Demostración con datos ficticios en el puerto 8790. No toca su base |
| `npm test` y `npm run typecheck` | Pruebas y tipos |
| `npm run build` | Compila la interfaz. Hágalo después de cambiar algo en `web/` |
| `npm run respaldo` | Copia la base en `data/respaldos/`. Conserva las últimas 30 |
| `npm run importar` | Importa el ControlMensual original. No lo modifica |
| `npm run importar:prestamos -- "<ruta de control_casa.db>"` | Trae las cuentas por cobrar de ControlMensual a Dinero prestado. Se puede repetir: no duplica |

Las opciones van en un archivo `.env`; la lista está en [Variables de entorno](docs/PUBLICAR.md#variables-de-entorno). `.env` y `data/` están en `.gitignore`: no los suba a un repositorio.

## Cómo funciona el mes

- En **Planificación** se guardan los ingresos fijos, gastos fijos, ahorros y deudas que se repiten. De ahí se crea el **presupuesto** de cada mes.
- El **saldo inicial** es el dinero disponible el día 1. Sin él, los saldos solo reflejan lo que entró y salió en el mes.
- Un gasto fijo se marca al pagarlo. Un **gasto del día a día**, como la gasolina o el súper, tiene un monto para todo el mes: con **Anotar** se agrega cada compra, en el presupuesto o en el inicio, y se ve cuánto queda. Las compras de su categoría que lleguen sin línea también se suman ahí.
- Un gasto fijo que en realidad se gasta por partes se pasa con **Lo gasto poco a poco**, al abrir su línea. Conserva lo pagado y los meses siguientes salen igual.
- Una compra que no corresponde a ninguna línea aparece en **Gastos extra**.
- Al **cerrar el mes** deja de contarse lo pendiente. Se puede volver a abrir.

Las compras históricas importadas aparecen en Tarjetas marcadas como **Aparte** y no suman en el presupuesto: el sistema anterior ya las tenía dentro de los pagos del mes y se contarían dos veces.

## Cómo le pagan

En **Mi perfil → Datos personales** cada persona dice si le pagan **semanal, bisemanal, quincenal o mensual**. Si no lo indica, es quincenal. De ahí sale cómo se divide cada mes: los filtros del presupuesto, sus totales, el PDF, la colilla y lo que se propone al crear ingresos, gastos y ahorros.

- Con pago semanal o bisemanal se pide la fecha de un pago; los demás se calculan a partir de ese. Cada parte va de un día de pago al siguiente, y los días antes del primer pago del mes cuentan en la primera.
- Los totales de arriba siguen el filtro: todo el mes, lo pendiente o una parte. Un gasto del día a día se reparte parejo entre las partes.
- Un pago cuenta en la parte del mes de su línea, aunque se haga otro día.
- Al cambiar la forma de pago, los presupuestos ya creados se dividen de la forma nueva sin cambiar sus líneas.

Un gasto fijo puede ser mensual, bimestral, trimestral, semestral o anual. Si no es mensual, se indica un mes en que toca (el marchamo, por ejemplo, en diciembre) y entra solo en los presupuestos de los meses que le corresponden, también al copiar otro mes.

Un gasto fijo puede dividirse entre las dos quincenas, o repetirse en cada pago si es semanal o bisemanal. Al editar o borrar un ingreso o gasto fijo se puede llevar el cambio a los presupuestos abiertos, del mes en curso en adelante: no toca donde ya hay algo pagado y, al editar, tampoco lo ajustado a mano.

## Dónde trabaja

En **Salarios → Empresas** se agregan una o varias. Cada una lleva sus rebajos, sus ajustes, sus colillas y sus incentivos.

- **Pública o privada.** Es lo primero que se escoge. En las públicas sale la lista de instituciones del país (`shared/instituciones.ts`), con opción de escribir otra; en las privadas se escribe el nombre. Las dos tienen aguinaldo; el salario escolar solo sale en las públicas.
- **Pensión.** En las públicas se escoge CCSS, JUPEMA o Poder Judicial. Al escoger la institución se propone la más usual, y se puede cambiar. En las privadas siempre es la CCSS.
- **Rebajos con los que empieza.** Todas: Enfermedad y Maternidad (5,5 %) y Banco Popular (1 %). Con la CCSS se suma IVM (4,33 %, vigente del 2026 al 2028); con el Poder Judicial, el 13 % de su fondo y el 0,5 % para administrarlo (Ley 9544), sin IVM; con JUPEMA, el 8 % del Régimen de Capitalización Colectiva y la póliza de vida del Magisterio. La Junta de la UCR (2,5 %) solo sale en la UCR. Todos se corrigen en **Ajustes**: manda la colilla.
- Al cambiar de pensión cambian los rebajos de los salarios nuevos; las colillas guardadas quedan igual.
- Un préstamo que le rebajan se liga a la empresa que lo rebaja.

## Cómo se crea un presupuesto

En **Presupuesto → Nuevo presupuesto** elija el mes y con qué empezar: sus ingresos y gastos fijos, una copia de otro mes o en blanco. Después agregue, cambie o quite líneas. Al agregar un gasto o ingreso se escoge si es **extra**, solo de ese mes, o **fijo**, que entra también en los presupuestos siguientes y en los nuevos. Si el mes ya existe, el mismo botón ofrece abrirlo o empezarlo de nuevo. Al rehacerlo, lo ya pagado o recibido vuelve a la línea que se llame igual; lo que no tenga línea queda como gasto extra.

El mes se ve por tipos: ingresos, gastos fijos separados por categoría, gastos del día a día, deudas y ahorros. Al tocar una línea se abre ahí mismo lo que lleva registrado. Un movimiento cargado al presupuesto que no corresponde a ninguna línea aparece solo en **Gastos extra**, y con el lápiz se puede pasar a una línea. Con el basurero se borra un movimiento, y **Quitar del presupuesto** saca la línea solo de ese mes.

**Cómo va de verdad** separa lo que ya recibió y pagó de lo que falta según el presupuesto. El resultado al cierre siempre usa lo real donde ya lo hay. Si algo llegó o se pagó por menos de lo previsto, al tocar la línea se marca **Ya está completo** y el resto deja de esperarse.

Con el botón **PDF** el presupuesto se descarga o se comparte, como PDF, desde el menú del teléfono (WhatsApp, correo u otra aplicación).

## Movimientos y compras de Wallet

- Cada movimiento se ve donde corresponde: en su **tarjeta**, en su **cuenta** y en el **presupuesto** al que se cargó. Los que no dicen con qué se pagó salen en **Cuentas > Sin cuenta**, para asignarlos.
- El botón **Buscar**, en Tarjetas y Cuentas, abre la lista de todo: filtra por comercio, categoría, forma de pago o si está fuera del presupuesto, y permite cambiar o borrar varios a la vez.
- Lo que llega de Apple Wallet queda en su propia pantalla, **Wallet**, y no aparece en sus tarjetas ni cuenta en nada hasta que usted lo apruebe. Lo rechazado se puede recuperar. Un pago que llegue marcado como rechazado por el banco no se registra.
- Al aprobar, o al anotar uno a mano, usted escoge en cuál presupuesto cuenta, aunque sea de otro mes, y a qué línea pertenece o si es un gasto extra. Si no escoge nada, queda sin presupuesto y sin categoría, solo para llevar el control.
- Un mes cerrado no recibe movimientos nuevos.

## Pagos que vienen

Calendario de tres meses con lo que falta pagar y recibir, y cuánto le va quedando después de cada pago. Sale de sus presupuestos; en un mes que aún no lo tiene, de sus ingresos y gastos fijos. También cuenta las deudas que paga aparte. El pago de una tarjeta aparece sin restarse, porque sus compras ya se restaron.

## Estado de cuenta del banco

En **Cuentas → Subir estado de cuenta** se escoge el archivo de Excel (`.xlsx`) o CSV que entrega el banco. Quioro reconoce las columnas, propone la categoría y separa lo que quizá ya estaba anotado. Nada se guarda hasta que usted lo revise, y subir el mismo archivo otra vez no repite nada. El archivo se lee en su equipo. No se leen PDF ni el formato `.xls` antiguo.

## Listas de compras

- Escriba como habla: `2 kg de arroz, leche x6, pan`. También puede pegar una lista completa. Lo que ya estaba por comprar suma su cantidad.
- Los artículos se ordenan **por pasillo**. Si alguno queda en el que no es, se cambia y Quioro lo recuerda.
- Muestra lo que suele comprar, cuánto saldría toda la lista según lo que pagó antes y dónde ha encontrado más barato cada artículo.
- El precio se pone en la tienda; Quioro propone el último que pagó.
- En la tienda, marque lo que compró y anote cuánto llevó y cuánto le costó, por unidad o por el total. Arriba ve cuánto lleva y cuánto le queda del presupuesto.
- Al terminar, el total queda como gasto de una línea del presupuesto del mes que escoja, como **gasto extra** o sin presupuesto. Si la compra ya llegó desde Wallet, elíjala para no contarla dos veces.
- Anote **dónde compró**: un lugar para toda la lista y, si algo lo compró en otro lado, se cambia en ese artículo, incluso después de pagar. En cada mes ve cuánto se fue en cada lugar.
- Las listas se ven **por mes**, tengan o no presupuesto. Las pendientes de otros meses salen al final.
- El botón **PDF** es opcional: sirve para imprimir la lista con casillas o compartirla. Ya comprada, trae los precios, el total y el gasto por lugar.

## Monedas

Cada persona agrega las que usa. Todas tienen **compra** y **venta** en colones: el dólar puede tomarlas de Hacienda y las demás llevan un valor propio. La compra se usa para lo que recibe, tiene guardado o le deben; la venta, para lo que gasta o debe. Los totales se muestran en colones. Lo ya registrado conserva el tipo de cambio de su día.

## Dinero prestado

- Registre a la persona, con su correo y teléfono, y lo que le prestó. Con tasa 0 no se calcula ni se menciona ningún interés; si cobra intereses, define la tasa anual y, si quiere, otra por atraso.
- La **forma de pago** puede ser sin fecha fija, un solo pago, cada semana, quincena o mes, o cada cierta cantidad de días. De ahí salen las fechas y lo atrasado.
- Al registrar un abono se abre su **comprobante**: se comparte como imagen, se descarga o se envía por correo con el PDF adjunto. En el teléfono, **Compartir** abre el menú donde se escoge WhatsApp u otra aplicación; en la computadora se descarga y se adjunta.
- Si activa los recordatorios de un préstamo, Quioro le escribe a la persona según su forma de pago: vea [docs/RECORDATORIOS.md](docs/RECORDATORIOS.md#a-quien-le-debe).
- **Enviar estado de cuenta** manda un correo con el detalle y el PDF adjunto: cada préstamo con sus movimientos, su saldo y los pagos que faltan. Los recordatorios automáticos llevan el detalle en el correo, sin PDF.
- Los PDF se abren dentro de Quioro, con botones para enviar, compartir o descargar.
- El estado de cuenta, el pagaré y el contrato se generan en PDF. Los dos últimos son modelos generales: pida a un abogado que los revise.
- Los abonos no crean movimientos. Si quiere ver ese dinero en una cuenta, anote el ingreso aparte.

## Recordatorios por correo

Quioro avisa antes de cada pago y el día que vence. Hay que indicarle qué correo los envía: vea [docs/RECORDATORIOS.md](docs/RECORDATORIOS.md).

## Cuentas y tarjetas

- Una **cuenta** es donde está el dinero: un banco, SINPE o efectivo. Una **tarjeta** es con qué se paga. Cada una tiene su página, y un gasto puede pagarse con cualquiera de las dos.
- Una tarjeta puede estar **ligada** a una cuenta, pero no es obligatorio. Lo que paga con débito o SINPE ligado sale de esa cuenta; en una de crédito, la cuenta solo indica desde dónde se paga.
- No se guardan números completos. De la tarjeta y de la cuenta, solo los últimos 4 dígitos.
- Una de débito sin cuenta pregunta de cuál sale. Al ligarla, sus compras se rebajan de esa cuenta, también las que ya había anotado después de definir su saldo.
- Una de **crédito** muestra su límite, lo usado y lo disponible. Se definen en **Límite y saldo** y cambian solos con cada compra y cada pago.
- Al crearla, Quioro pregunta si quiere **llevar el saldo**. Si dice que sí, suma y resta con cada movimiento; si no, solo guarda los movimientos. Se puede cambiar después o corregir si se desfasa.
- Lo registrado antes de definir el saldo se da por incluido, y lo de fecha anterior no lo cambia.
- Pagar la tarjeta es una **transferencia** desde su cuenta: baja la deuda y no cuenta como gasto, porque las compras ya se sumaron.
- El **efectivo** siempre existe, no lleva saldo y sirve para saber cuánto pagó así.

## Monedas

Cada persona escoge en **Mi perfil** su moneda principal: con ella empieza cada movimiento y se usa cuando Wallet no la indica. Si una compra viene en otra moneda, puede escribir cuánto le cobraron de verdad; si no, se usa su tipo de cambio. Los presupuestos y totales se llevan en colones. Al anotar solo se ofrecen la principal y las que haya agregado en **Monedas**; si la principal no es el colón, los colones se agregan ahí mismo.

## Avisos del resumen

**Necesita su atención** junta lo que importa hoy: pagos vencidos o por vencer, ahorros atrasados, personas que no han pagado, deudas sin pago anotado o que no bajan, y gastos que pasaron lo previsto. Cada aviso lleva a donde se resuelve y desaparece al resolverlo.

## Deudas y dinero prestado

- **Deudas** se agrupa por lugar: todo lo que debe en el mismo banco, tienda o persona queda junto.
- Si no sabe la tasa, basta con el saldo. Con cada pago anota en cuánto quedó la deuda y la diferencia se guarda como intereses o cargos.
- En cada deuda escoge **cómo la paga**: por aparte (lo normal), en el presupuesto de cada mes o **rebajada del salario**.
- Si la cuota incluye una **póliza**, anótela en su campo: es parte de lo que paga, pero no baja la deuda.
- **Pagar más rápido**, dentro de cada deuda, muestra cuánto se adelanta y cuánto deja de pagar si abona algo aparte de la cuota, cada mes o una sola vez. El monto mensual se puede guardar como plan. El abono extraordinario baja la deuda sin contar como la cuota del mes.
- El interés se calcula **igual todos los meses** (tasa anual entre 12) o **por los días de cada mes** (sobre 365, como la Junta de la UCR). Se escoge en cada deuda; si el recibo trae otro monto, al registrar el pago se corrige y manda ese.
- Lo rebajado del salario sale como deducción en cada salario nuevo y con él se anota el pago. Al editar o borrar el salario, el pago se corrige solo. No entra en el presupuesto, porque el salario neto ya viene rebajado. Los salarios que ya estaban registrados no se tocan.
- **Dinero prestado** muestra primero a las personas y, dentro de cada una, lo que le debe.

## Personas y permisos

Para registrarse, la persona escribe su nombre, su correo y su contraseña dos veces. Le llega un enlace que vence en 24 horas; al abrirlo confirma con esa contraseña y se crea la cuenta, y entra de una vez. Nadie tiene que aprobarla.

- **¿Olvidó su contraseña?** envía un enlace de un solo uso que vence en 1 hora. Al cambiarla se cierran las sesiones abiertas.
- La contraseña lleva al menos 10 caracteres, con minúscula, mayúscula, número y símbolo. La pantalla marca lo que ya cumple y dice si es débil, regular o fuerte. Las que ya existían siguen sirviendo.
- La sesión se cierra a los 15 minutos sin usarse, con un aviso un minuto antes.
- Todo cambio de contraseña se avisa al correo registrado. Si cambia de correo, el nuevo se confirma antes de usarse y se avisa al anterior.
- Hay topes de intentos y de correos: 5 registros por hora desde una misma conexión, 3 al día por dirección y 60 al día en total. Los correos de registro no llevan texto escrito por quien llenó el formulario.
- Sin correo de salida configurado ([docs/RECORDATORIOS.md](docs/RECORDATORIOS.md)), el registro y el olvido no se ofrecen: el superadministrador crea las cuentas y entrega el enlace.

El superadministrador crea, corrige, bloquea o borra cuentas, genera enlaces para poner la contraseña y puede cerrar el registro para que nadie más se inscriba. No tiene presupuesto propio ni puede ver montos ni movimientos ajenos desde la aplicación. Una cuenta nueva empieza en blanco. Quien administre el servidor sí tiene acceso al archivo de la base.

En **Accesos** queda cada intento de entrar durante 180 días: persona, fecha, IP, lugar aproximado, equipo y resultado. El lugar lo deduce Vercel de la IP; en una instalación propia no se conoce. En **Bitácora** queda lo que se hace en la administración.

## Estructura

```mermaid
flowchart LR
  A[Navegador] -->|cookie de sesión| S[server/ · Hono]
  I[Atajos del iPhone] -->|llave propia| S
  S --> D[(SQLite o Turso)]
  C[shared/ · cálculos] --- S
  C --- A
```

| Carpeta | Contenido |
| --- | --- |
| `shared/` | Cálculos de dinero, fechas, plan, ahorros y salario. Los usan el servidor y la interfaz |
| `server/` | API, seguridad y base de datos |
| `web/` | Interfaz en React |
| `scripts/` | Importación, demostración y respaldo |
| `tests/` | Pruebas de cálculos y de la API |

Los montos se guardan como enteros en céntimos. Los cambios de la base van en `server/esquema.ts`, siempre como una migración nueva al final; se aplican al arrancar.

## Más

- [Conectar el iPhone](docs/ATAJOS.md)
- [Publicarlo en un servidor](docs/PUBLICAR.md)
