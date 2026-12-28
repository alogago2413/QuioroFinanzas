# Conectar el iPhone

Cada pago con Apple Pay puede llegar solo a Caudal mediante una automatización de Atajos.

> **Sin probar todavía en un iPhone real.** La dirección que recibe las compras sí está probada. Los nombres de los menús pueden variar según la versión de iOS.

## Crear la automatización

1. En Caudal abra **Apple Wallet**, cree una llave y cópiela. Solo se muestra una vez.
2. En el iPhone abra **Atajos > Automatización** y agregue una de tipo **Transacción** (en algunas versiones, **Wallet**).
3. Elija las tarjetas y la opción de ejecutar inmediatamente, sin preguntar.
4. Agregue la acción **Obtener contenido de URL** con la dirección que muestra Caudal, terminada en `/api/v1/transacciones`.
5. Método **POST**. Encabezado `Authorization` con el valor `Bearer ` seguido de la llave.
6. Cuerpo **JSON** con tres campos de texto, tomados de la **Entrada del atajo**:

| Campo | Dato |
| --- | --- |
| `monto` | Importe |
| `comercio` | Comercio |
| `tarjeta` | Tarjeta o pase |

Apple describe el activador en su [guía de Atajos](https://support.apple.com/guide/shortcuts/apd58d46713f/ios).

Para comprobar la llave sin comprar nada, haga otro atajo con método **GET** a `/api/v1/prueba` y el mismo encabezado.

## Qué hace Caudal

- Busca la tarjeta por su nombre en Wallet. Si no existe, la crea. Si quedó duplicada, edite la tarjeta original y escriba ahí el nombre de Wallet.
- Deja la compra en **Movimientos > Por aprobar**. No cuenta en nada hasta que usted la apruebe. Si ya conoce el comercio, sugiere el mismo lugar.
- Convierte otras monedas con el tipo de cambio que usted definió en **Monedas**.
- Ignora una compra idéntica recibida en menos de dos minutos. Dos compras reales iguales en ese lapso cuentan como una; anote la segunda a mano.

- Actualiza el saldo de la tarjeta al aprobar la compra, si usted ya lo definió en **Tarjetas**.
- Muestra en **Apple Wallet** las últimas compras recibidas y las que fallaron, con el motivo y un botón para anotarlas a mano. Lo que nunca salió del teléfono no puede aparecer ahí.

También acepta los campos en inglés: `amount`, `merchant` y `card`.

Campos opcionales: `moneda` (`CRC`, `USD` o `EUR`), `fecha` e `id`, un identificador único para evitar repetidos.

## Límites

- Solo llegan pagos hechos con Apple Pay. La tarjeta física y las compras en línea sin Apple Pay se anotan a mano.
- Si no hay internet o el servidor está dormido, la compra puede perderse. Atajos no garantiza un reintento.
- Quien tenga la llave puede agregar compras, pero no leer sus finanzas. Si pierde el teléfono, anúlela en Caudal.

## Probar en la red de la casa, sin publicar

El teléfono y la computadora deben estar en la misma red Wi-Fi de confianza.

1. En `.env` ponga `HOST=0.0.0.0` y reinicie Caudal.
2. Busque la dirección IPv4 del equipo con `ipconfig`.
3. En el iPhone abra `http://ESA-DIRECCION:8780`. Si no carga, permita Node.js en el Firewall de Windows solo para redes privadas. En un equipo institucional eso puede requerir a TI.

En esta modalidad los datos viajan sin cifrar por la red. Úsela solo para probar y vuelva después a `HOST=127.0.0.1`. No está confirmado que Atajos acepte direcciones `http://`; si las rechaza, hace falta publicarlo con HTTPS.
