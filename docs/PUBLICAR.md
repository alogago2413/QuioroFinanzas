# Publicar Caudal

Es un solo proceso de Node.js con una base SQLite. Sirve en cualquier servidor que ofrezca **Node.js 24 o superior** y **HTTPS**.

> El modo de producción se probó en este equipo. Ningún servicio de esta guía se ha probado todavía con Caudal.

## Cuál escoger

| Opción | Base | Considere |
| --- | --- | --- |
| Vercel, plan Hobby | Turso | Para uso personal. Los recordatorios salen una vez al día, entre 7 y 8 a. m. |
| Servicio gratuito, como Render | Turso | Se duerme sin uso; una compra del iPhone puede fallar mientras despierta |
| Servidor propio o VPS pequeño | Archivo SQLite | Siempre despierto. Usted se encarga de los respaldos |

**Recomendación:** si va a usar el iPhone a diario, un servidor que no se duerma.

En el plan gratuito de Render el servicio se duerme tras 15 minutos sin uso, tarda cerca de un minuto en despertar y **pierde los archivos locales** ([documentación](https://render.com/docs/free)). Ahí la base debe estar en Turso. Revise los límites vigentes en [turso.tech/pricing](https://turso.tech/pricing).

## Variables de entorno

| Variable | Valor |
| --- | --- |
| `NODE_ENV` | `production` |
| `PUBLIC_URL` | Dirección pública, por ejemplo `https://caudal.ejemplo.com`. Obligatoria y con HTTPS |
| `HOST` | `0.0.0.0` en un servicio administrado; `127.0.0.1` detrás de un proxy en el mismo servidor |
| `PORT` | El que indique el servicio; por defecto 8780 |
| `DATABASE_URL` | `file:./data/caudal.db`, o la dirección `libsql://…` de Turso |
| `DATABASE_AUTH_TOKEN` | Solo con Turso. Es un secreto: guárdelo en las variables del servicio |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Opcionales, para los [recordatorios por correo](RECORDATORIOS.md). `SMTP_PASS` es un secreto |
| `TRUST_PROXY` | `1` solo si Caudal está detrás de un proxy que usted controla o el del servicio |

## Vercel con Turso

`vercel.json` indica cómo compilar, tanto desde GitHub como desde este equipo. `data/` y `.env` nunca se suben. Desde la carpeta del proyecto:

1. `npx vercel login` y `npx vercel link`, para entrar y crear el proyecto.
2. `npx vercel integration add tursocloud --name caudal-db --billing-plan starter --meta region=iad1 -e production --no-env-pull`, para crear la base gratuita. Define en el proyecto `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN`.
3. En las variables de **Production** agregue `PUBLIC_URL` con la dirección del sitio y `CRON_SECRET`, un texto aleatorio de 32 letras y números que protege la tarea diaria. Para los recordatorios, también las `SMTP_*`.
4. `npx vercel env run -e production -- npm run subir`, para copiar los datos locales. Solo funciona con la base vacía y comprueba que los totales coincidan.
5. `npx vercel deploy --prod`, para publicar.

Para que cada cambio se publique solo, suba el proyecto a un repositorio **privado** de GitHub y ejecute `npx vercel git connect`. Desde entonces, cada `git push` a `main` publica una versión nueva. Antes de un cambio en la base haga `npx vercel env run -e production -- npm run respaldo`: guarda una copia de la nube en `data/respaldos/`.

Desde que publique, use **solo** el sitio: lo que anote en este equipo no se pasa a la nube.

## Servicio administrado con Turso

1. Cree una base en Turso y copie su dirección y un token.
2. Suba el proyecto a un repositorio **privado**. `data/` y `.env` no se suben.
3. Cree un servicio web de Node.js:
   - Compilación: `npm ci --include=dev && npm run build`
   - Inicio: `npm start`
   - Comprobación de salud: `/api/salud`
4. Configure las variables, con `TRUST_PROXY=1`.
5. Abra el enlace `/iniciar#…` que aparece en el registro del servicio.

## Servidor propio

1. Copie el proyecto sin `node_modules/`. Ejecute `npm ci`, `npm run build` y `npm start` con las variables anteriores.
2. Mantenga el proceso con el administrador de servicios del sistema (systemd en Linux; un servicio o tarea programada en Windows Server).
3. Ponga delante un proxy con HTTPS: Caddy, Nginx o IIS con URL Rewrite y ARR. Debe conservar el encabezado `Host` y agregar `X-Forwarded-For`. No exponga el puerto 8780.
4. Programe `npm run respaldo` cada día y guarde copias fuera del servidor.

Ejecute **una sola instancia** si la base es un archivo.

## Llevar sus datos actuales

- **Servidor propio:** haga `npm run respaldo` y copie el archivo creado como `data/caudal.db`, con Caudal detenido en el destino.
- **Turso:** `npm run subir`, con la dirección y el token de la base definidos en el entorno.

## Actualizar

Respalde, reemplace los archivos, ejecute `npm ci` y `npm run build`, y reinicie. Las migraciones se aplican al arrancar.
