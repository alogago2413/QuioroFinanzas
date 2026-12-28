# Recordatorios de pago por correo

Caudal manda un correo unos días antes de cada pago y otro el día que vence. Incluye los gastos fijos, las cuotas de deudas y los aportes de ahorro que siguen pendientes en un presupuesto abierto, y el pago de las tarjetas de crédito que tengan **día de pago**. Lo que ya se registró como pagado no se recuerda.

Cada persona elige en **Mi cuenta** si los recibe y con cuántos días de anticipación (3 si no lo cambia).

## A quien le debe

En **Dinero prestado**, cada préstamo tiene su propio interruptor de recordatorios. Viene apagado y necesita el correo de la persona y una forma de pago con fechas. Caudal le escribe los días antes que usted escoja, el día del pago y, si se atrasa, cada cierto tiempo hasta que pague. También puede enviarle un recordatorio o un estado de cuenta cuando quiera, y ver antes lo que va a recibir.

El mensaje sale desde la cuenta del sistema con el nombre de usted, y la respuesta le llega a su correo. En **Mis datos de cobro** se escribe cómo pagarle.

## Activarlos

Caudal necesita un servidor SMTP que envíe los correos. Defina estas variables, en `.env` si lo usa en su equipo o en el proyecto si está en Vercel. Mientras falten, Caudal no ofrece los recordatorios, el registro de personas ni el olvido de contraseña.

| Variable | Valor |
| --- | --- |
| `SMTP_HOST` | Servidor de su proveedor de correo |
| `SMTP_PORT` | `587` (por defecto) o `465` |
| `SMTP_USER` | Usuario, casi siempre la dirección de correo |
| `SMTP_PASS` | Contraseña. Es un secreto: no la comparta ni la suba a un repositorio |
| `SMTP_FROM` | Dirección que envía. Si falta, se usa `SMTP_USER` |

Con Gmail el servidor es `smtp.gmail.com` y la contraseña es una **contraseña de aplicación**, no la de su cuenta. Se crea en la configuración de seguridad de Google y requiere la verificación en dos pasos.

En Vercel, la contraseña se agrega con el comando siguiente, que la pide sin mostrarla. Después hay que publicar de nuevo:

```powershell
npx.cmd vercel env add SMTP_PASS production --sensitive
```

Para cambiar la cuenta que envía, cambie juntas `SMTP_USER`, `SMTP_FROM` y `SMTP_PASS`, y publique de nuevo.

Para comprobarlo, use **Mi cuenta → Recordatorios de pago → Enviar una prueba**.

## Cuándo se envían

- En Vercel se revisa una vez al día, entre 7 y 8 a. m. En los demás casos, Caudal revisa al iniciar y cada 30 minutos, desde las 7 a. m. (hora de Costa Rica).
- Solo envía mientras está encendido. En su equipo, los avisos salen cuando lo abre; un pago vencido se sigue recordando hasta una semana después si no se avisó antes.
- Si el servicio donde lo publica se duerme por inactividad, los avisos esperan hasta la siguiente visita.
- Si el servidor de correo falla, se intenta de nuevo en la siguiente revisión.
