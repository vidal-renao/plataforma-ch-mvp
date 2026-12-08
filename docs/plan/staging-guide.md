# Guía: entorno de pruebas (staging)

Objetivo: comprobar en un entorno remoto, **solo con datos inventados**, lo que no se puede probar en local, empezando
por el lector de PDF en Vercel. No es producción y no sustituye a `gate1-deploy-checklist.md`.

## Reglas
- **No importes el repositorio desde GitHub en el panel de Vercel ni conectes Git:** publicaría `main`, y `CLAUDE.md`
  prohíbe desplegar a producción sin aprobación. Se despliega desde la terminal.
- **Nunca `vercel --prod`.** Las variables se añaden **solo al entorno Preview**.
- Proyecto Supabase **nuevo y solo para pruebas**; no se reutilizará como producción.
- Ningún documento real. Ninguna credencial AWS.
- Las claves y contraseñas las escribes tú en los paneles o en la terminal. No las pegues en el chat.

## Paso 0 — Aprobación (te toca a ti)
Añade en `MEMORY.md`, bajo "Gates de Aprobación":

> - Aprobado (fecha): entorno de pruebas remoto (Supabase + preview de Vercel), solo datos inventados, sin producción.

## Paso 1 — Cuentas
Supabase, Vercel y Cloudflare, con verificación en dos pasos.

## Paso 2 — Supabase
1. Panel > New project. Nombre `ch-mvp-staging`, región **Central EU (Frankfurt)**. Guarda la contraseña de la base
   de datos en tu gestor de contraseñas.
2. En la terminal, en la carpeta del proyecto (el identificador está en Project Settings > General):

```powershell
npx supabase login
```
```powershell
npx supabase link --project-ref <identificador>
```
```powershell
npx supabase db push --linked --dry-run
```
Comprueba que lista las migraciones del repositorio y que el proyecto es el de pruebas. Después:

```powershell
npx supabase db push --linked
```
```powershell
npx supabase migration list --linked
```
No uses `supabase config push`: enviaría la configuración local (direcciones `localhost`, claves de prueba).

3. Ajustes en el panel (checklist B a E; los nombres de menú pueden variar):
   - Auth: alta pública **desactivada**; contraseña mínima 10; "secure password change" activado; confirmación de
     email como está hoy (desactivada, decisión N7 pendiente).
   - Auth: access token 900 s; enlace de email 1800 s.
   - Auth > Hooks: "Password Verification Attempt" > Postgres > `public.hook_password_verification_attempt`.
   - Storage: bucket `documents` privado; conexión por protocolo S3 **desactivada**.
4. Project Settings > API: ten a mano la URL, la clave `anon` y la `service_role` (las claves "legacy" en formato JWT,
   que son con las que está probado el código).

## Paso 3 — Cloudflare Turnstile
Turnstile > Add widget, modo gestionado. Dominio: el nombre fijo que usarás en el paso 5
(`<tu-nombre>-staging.vercel.app`). Pon la clave secreta en Supabase > Auth > Bot protection (Turnstile).
Las claves de prueba no sirven: la app las rechaza en Vercel.

## Paso 4 — Proyecto de Vercel (sin desplegar todavía)
1. Ya preparado en el repositorio: `.vercelignore` (no sube `.env.local`, resultados de pruebas, evidencia ni
   `muestras/`) y Node fijado a `24.x` en `package.json`. PDF inventados para las pruebas: carpeta `muestras/`.
2. En la terminal:

```powershell
npm install --global vercel@latest
```
```powershell
vercel login
```
```powershell
vercel project create ch-mvp-staging
```
```powershell
vercel link --project ch-mvp-staging
```
3. Panel > Project Settings: **Node.js 24.x** y región de funciones **Frankfurt (fra1)**. Deja activada la
   protección de previews (Vercel Authentication).

## Paso 5 — Variables (solo Preview)
Genera cada secreto (queda en el portapapeles):

```powershell
$b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) | Set-Clipboard
```

Añade cada una con `vercel env add <NOMBRE> preview` (pide el valor sin mostrarlo en el comando):

| Variable | Valor |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto de pruebas |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | clave anon |
| `SUPABASE_SERVICE_ROLE_KEY` | clave service_role |
| `APP_ORIGIN` | `https://<tu-nombre>-staging.vercel.app` |
| `TRUSTED_IP_HEADER` | `x-vercel-forwarded-for` |
| `ABUSE_KEY_SECRET` | secreto generado |
| `CRON_SECRET` | otro secreto generado (guárdalo: hace falta en la prueba 7) |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | clave pública del widget |
| `TURNSTILE_SECRET_KEY` | clave secreta del widget |
| `EXTRACTION_PROVIDER` | `local-parser` |

En Supabase > Auth > URL Configuration: `site_url` = el `APP_ORIGIN` y como redirección **solo**
`<APP_ORIGIN>/api/auth/callback**`.

## Paso 6 — Desplegar la preview

```powershell
vercel deploy
```
**Comprueba que la salida dice Preview, no Production.** No he podido confirmar en la documentación si el primer
despliegue de un proyecto nuevo se marca como Preview. Si saliera Production, no tendría variables y la app no
arrancaría; aun así, para y avísame.

Después fija el nombre estable:

```powershell
vercel alias set <url-del-despliegue> <tu-nombre>-staging.vercel.app
```

## Paso 7 — Pruebas (por orden)
1. **Lector de PDF (la importante):** subir una nómina inventada (te la genero) → propuestas sin error 503.
   Si responde `parser_unavailable`, para: hay que decidir otro alojamiento para el lector.
2. Arranque: `vercel logs --deployment <url>` sin errores de configuración.
3. Alta, inicio de sesión y captcha.
4. PDF de 6 MB: se sube, avisa de que no se analiza y se ve entero.
5. Recuperación de contraseña (requiere SMTP propio, checklist E1).
6. Hook de contraseñas: 50 fallos y luego la correcta rechazada (checklist I3).
7. Limpieza de Storage (el cron **no** corre solo en previews):

```powershell
vercel curl /api/cron/storage-cleanup --deployment <url> -- --header "Authorization: Bearer <CRON_SECRET>"
```
Debe responder `{"removed": 0}` o un número. Este comando deja el secreto en el historial de la terminal: al
terminar, cámbialo.

## Al terminar
Anota los resultados en `MEMORY.md`. Si no se va a usar más, borra el proyecto de Vercel y pausa el de Supabase.
