# Conectar el iPhone

Cada pago con Apple Pay puede llegar solo a Caudal mediante una automatización de Atajos.

> **Sin probar todavía en un iPhone real.** La dirección que recibe las compras sí está probada. Los pasos de iOS 27 salen de la [guía de Apple](https://support.apple.com/guide/shortcuts/add-automations-apdfbdbd7123/ios) y de guías de otras aplicaciones; alguna palabra puede variar según el idioma del teléfono.

## Crear la automatización

Los pasos completos, con botones para copiar, están en Caudal en **Conectar iPhone**. Ábralos en el mismo iPhone.

En **iOS 27** la automatización va dentro del atajo; ya no se crea desde una pestaña aparte:

1. En Caudal cree una llave. Solo se muestra una vez.
2. En **Atajos** toque **+**. Busque **Automatización**, escoja **Cartera** y **Cuando acerco una tarjeta de pago o pase**. Queda como el primer bloque.
3. Agregue la acción **Obtener contenido de URL** con la dirección que muestra Caudal, terminada en `/api/v1/transacciones`.
4. Método **POST**. Encabezado `Authorization` con el valor `Bearer ` seguido de la llave.
5. Cuerpo **JSON** con cuatro campos de texto, tomados de la variable **Transacción** del primer bloque:

| Campo | Dato |
| --- | --- |
| `monto` | Monto, Cantidad o Importe |
| `comercio` | Comercio |
| `tarjeta` | Tarjeta o pase |
| `nombre` | Nombre |

6. En el primer bloque encienda **Automatización** y apague **Confirmar antes de ejecutar**. En **ⓘ > Privacidad** permita ejecutarlo con el iPhone bloqueado.

En **iOS 26 o anterior** se crea en la pestaña **Automatización**, con el tipo **Wallet** (**Transacción** hasta iOS 18) y **Ejecutar inmediatamente**. Los campos salen de la variable **Entrada del atajo**.

Para comprobarlo sin comprar nada, ejecute el atajo a mano: llega sin datos de compra y Caudal lo anota como prueba. También responde a un `GET` en `/api/v1/prueba` con el mismo encabezado.

## Compartir el atajo ya armado

Para que las demás personas no tengan que armarlo, quien administra lo prepara una sola vez en su iPhone con iOS 27 y Caudal lo ofrece con el botón **Agregar el atajo**.

1. Duplique el atajo que ya le funciona. Trabaje sobre la copia.
2. Debajo del primer bloque agregue una acción **Texto**, vacía. En el encabezado `Authorization` deje `Bearer ` y, después del espacio, la variable de ese **Texto** en lugar de su llave.
3. En los ajustes del atajo abra **Configuración** (Setup) y agregue una pregunta para el campo de ese **Texto**: «Pegue su llave de Caudal». Deje vacía la respuesta por defecto.
4. Revise que su llave no quede escrita en ninguna parte. Quien la tenga puede anotar compras en su cuenta.
5. Toque **Compartir** y **Copiar enlace de iCloud**.
6. En Caudal, con la cuenta de administración, péguelo en **Personas > Atajo para iPhone**.

Quien lo recibe crea su llave, toca **Agregar el atajo**, lo ejecuta una vez, pega la llave y enciende la automatización. Eso último no se puede hacer por la persona: el iPhone lo recibe apagado.

Lo que se sabe y lo que falta comprobar:

- Apple documenta las [preguntas de importación](https://support.apple.com/guide/shortcuts/add-import-questions-to-shared-shortcuts-apdf330fd3a0/ios): el dato no se comparte y se le pide a quien lo recibe.
- Que el atajo compartido lleve su automatización, y que llegue apagada, sale de [guías de terceros](https://calpaper.app/guides/shortcuts-automation-not-running/) para iOS 27. Con el disparador de Cartera no está comprobado: pruébelo con otro iPhone antes de compartirlo.
- En iOS 26 o anterior la automatización se crea a mano. Caudal muestra ahí los pasos completos.

## Qué hace Caudal

- Busca la tarjeta por el nombre que manda Wallet o por sus últimos 4 dígitos. Si no la reconoce, no crea nada: la compra llega igual y, al revisarla, usted escoge cuál es o la registra. Desde ahí la reconoce sola.
- Muestra cómo llegó cada compra: tarjeta, monto y moneda. Si la moneda no venía, usa su moneda principal y lo avisa para que la corrija.
- Si por error llegara un número de tarjeta completo, guarda solo los últimos 4 dígitos.
- Deja la compra en **Wallet**. No cuenta en nada hasta que usted la apruebe. Si ya conoce el comercio, al escoger un presupuesto propone la línea.
- Descarta los pagos que lleguen marcados como rechazados (`rechazado`, `declinado`, `denegado`, `declined` y similares, en cualquier campo). Quedan anotados en **Últimas compras recibidas**, sin crear una compra.
- Avisa si hay dos compras iguales con 30 minutos o menos de diferencia, por si una fue un intento rechazado.
- Convierte otras monedas con el tipo de cambio que usted definió en **Monedas**.
- Ignora una compra idéntica recibida en menos de dos minutos. Dos compras reales iguales en ese lapso cuentan como una; anote la segunda a mano.

- Actualiza el saldo de la tarjeta al aprobar la compra, o el de la cuenta a la que está ligada, si usted decidió llevarlo.
- Muestra en **Conectar iPhone** las últimas compras recibidas y las que fallaron, con el motivo y un botón para anotarlas a mano. Lo que nunca salió del teléfono no puede aparecer ahí.

También acepta los campos en inglés: `amount`, `merchant`, `card`, `name` y `status`.

La moneda se toma del campo `moneda` o del símbolo que traiga el monto, como `₡` o `US$`. No está confirmado que Atajos ofrezca la moneda como dato aparte; por eso se puede corregir al aprobar.

Campos opcionales: `moneda` (`CRC`, `USD` o `EUR`), `fecha` e `id`, un identificador único para evitar repetidos.

## Límites

- Apple no documenta cómo se ve un pago rechazado en Atajos. Si llega igual que uno aprobado, Caudal no puede distinguirlo: queda por aprobar, sin contar en nada, y se rechaza ahí. El campo `nombre` se guarda en las recepciones para poder reconocerlo.
- Solo llegan pagos hechos con Apple Pay. La tarjeta física y las compras en línea sin Apple Pay se anotan a mano.
- Si no hay internet o el servidor está dormido, la compra puede perderse. Atajos no garantiza un reintento.
- Quien tenga la llave puede agregar compras, pero no leer sus finanzas. Si pierde el teléfono, anúlela en Caudal.

## Probar en la red de la casa, sin publicar

El teléfono y la computadora deben estar en la misma red Wi-Fi de confianza.

1. En `.env` ponga `HOST=0.0.0.0` y reinicie Caudal.
2. Busque la dirección IPv4 del equipo con `ipconfig`.
3. En el iPhone abra `http://ESA-DIRECCION:8780`. Si no carga, permita Node.js en el Firewall de Windows solo para redes privadas. En un equipo institucional eso puede requerir a TI.

En esta modalidad los datos viajan sin cifrar por la red. Úsela solo para probar y vuelva después a `HOST=127.0.0.1`. No está confirmado que Atajos acepte direcciones `http://`; si las rechaza, hace falta publicarlo con HTTPS.
