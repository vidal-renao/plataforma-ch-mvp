# Gate 1 — Lista de pasos de despliegue

Pasos manuales en paneles y entornos remotos que el código local **no puede garantizar**. Reúne lo repartido en
`decisions-phase-3.md` y `MEMORY.md` (2026-12-04). Cada paso indica cómo comprobarlo.

> **Bloqueo vigente (CLAUDE.md):** no se despliega a producción ni se conectan credenciales productivas sin la
> aprobación expresa del Gate 1 en `MEMORY.md`. Esta lista prepara ese paso; no lo autoriza.

Los nombres de los menús de Supabase, Vercel y Cloudflare pueden cambiar: si no coinciden, buscar el ajuste por su nombre técnico (entre `código`).

**Orden:** Supabase (A–E) → Cloudflare (F) → Vercel (G) → infraestructura (H) → pruebas en staging (I).
La app **no arranca** si faltan las variables de G o si Supabase no tiene el alta cerrada (B) y el captcha activo (D):
`src/instrumentation.ts` lo comprueba al iniciar.

---

## A. Proyecto Supabase

- [ ] **A1. Región UE Frankfurt (`eu-central-1`)** (nDSG/RGPD). La región no se cambia después: elegirla al crear el proyecto.
- [ ] **A2. Migraciones aplicadas** (`npx supabase db push` contra el proyecto remoto). Las de Gate 1:
  `20261204000000_abuse_budget`, `20261205000000_password_hook`, `20261205010000_password_recovery`,
  `20261206000000_documents_immutable`, `20261206010000_storage_hygiene`, `20261206020000_documents_server_registration`, `20261206030000_orphan_claims`.
  - Comprobar: `npx supabase migration list` muestra local = remoto.
- [ ] **A3. Bucket `documents` privado** (lo crea la migración; confirmar `public = false` en Storage).
- [ ] **A4. Plan con el hook "Password Verification Attempt"** (confirmado por el propietario, 2026-12-04).

## B. Auth > Ajustes generales

- [ ] **B1. Alta pública cerrada**: `enable_signup = false` ("Allow new users to sign up" desactivado). Las cuentas las crea el servidor tras el captcha y el límite por IP.
  - Comprobar: `GET <SUPABASE_URL>/auth/v1/settings` con la clave anon → `"disable_signup": true`.
- [ ] **B2. Contraseña mínima de 10 caracteres** (`minimum_password_length = 10`).
- [ ] **B3. Cambio de contraseña seguro**: `secure_password_change = true`.
- [ ] **B4. Confirmación de email**: hoy `enable_confirmations = false`. **Decisión pendiente del propietario (N7).**

## C. Auth > URL Configuration

- [ ] **C1. `site_url` = `APP_ORIGIN`** (p. ej. `https://dominio`, sin ruta).
- [ ] **C2. Redirecciones: SOLO `<APP_ORIGIN>/api/auth/callback**`.** Ni comodines ni entradas de `localhost`: con una lista laxa, un destino ajeno recibiría el código de recuperación de la víctima.

## D. Auth > Seguridad

- [ ] **D1. Hook "Password Verification Attempt" activado** (Auth > Hooks), tipo Postgres: `public.hook_password_verification_attempt`.
  - Comprobar en staging (ver I3).
- [ ] **D2. Captcha (Bot protection): proveedor Turnstile, clave secreta REAL** (la de producción de Cloudflare, nunca `1x000…AA`).
  - Comprobar: la app arranca. La sonda de arranque falla si Supabase acepta un inicio de sesión sin token o, en producción, con el token de prueba.
- [ ] **D3. Duración de tokens** (el `config.toml` local no se aplica al remoto; `tests/unit/auth-config.test.ts` solo vigila el local):
  - [ ] `jwt_expiry = 900` (access token 15 min).
  - [ ] `otp_expiry = 1800` (enlace del email 30 min).
- [ ] **D4. Límites de Supabase (Auth > Rate Limits)**: el límite de inicio de sesión por IP cuenta todo lo que pasa por la acción del servidor como una sola IP (la de Vercel). Revisar `sign_in_sign_ups` (local 600/5 min) y subirlo si es bajo; si no, unos pocos atacantes lo agotan para todos.

## E. Email (SMTP)

- [ ] **E1. SMTP propio** (Auth > SMTP Settings). El envío por defecto de Supabase admite pocos emails por hora para todo el proyecto: sin SMTP propio nadie puede recuperar su cuenta.
- [ ] **E2. Dimensionar `email_sent`** (Rate Limits) para el SMTP propio, y `max_frequency = 60s` por dirección.
- [ ] **E3. Plantilla de recuperación**: el enlace debe llevar a `{{ .RedirectTo }}` con el flujo PKCE (por defecto, sí). Comprobar con I4.

## F. Cloudflare Turnstile

- [ ] **F1. Widget creado** con modo gestionado; anotar la clave pública (sitekey) y la secreta.
- [ ] **F2. Dominios del widget restringidos** al dominio de producción (y los de staging/preview que se usen).
- [ ] **F3. La clave secreta va en DOS sitios**: Supabase (D2) y Vercel (`TURNSTILE_SECRET_KEY`).

## G. Vercel — variables de entorno

Obligatorias en **producción y previews** (fuera de `next dev`, si falta alguna la app no arranca). Los crons de Vercel solo corren en producción:

| Variable | Valor | Notas |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto | |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | clave anon | |
| `SUPABASE_SERVICE_ROLE_KEY` | clave service_role | Solo servidor; **nunca** con prefijo `NEXT_PUBLIC_`. |
| `APP_ORIGIN` | `https://dominio` | Igual que `site_url` (C1). |
| `TRUSTED_IP_HEADER` | `x-vercel-forwarded-for` | Nunca `x-forwarded-for` sin un proxy que lo reescriba. |
| `ABUSE_KEY_SECRET` | aleatorio, ≥ 32 caracteres | Propio por entorno. Generar con `openssl rand -base64 48`. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | sitekey real | Se fija al compilar: cambiarla exige redesplegar. |
| `TURNSTILE_SECRET_KEY` | secreta real | Las de prueba se rechazan en cualquier entorno de Vercel. |
| `CRON_SECRET` | aleatorio, ≥ 16 caracteres | Cron diario de limpieza de Storage (`vercel.json`); Vercel lo envía como Bearer. |
| `EXTRACTION_PROVIDER` | `local-parser` | `bedrock-eu` bloqueado hasta configurar AWS (ver H5). |

- [ ] **G1. Todas las variables** en producción; en previews, con su propio proyecto Supabase o **sin** la `service_role` productiva (una preview puede apuntar a la base productiva).
- [ ] **G2. Node >= 24** en el runtime (Project Settings > Node.js Version): el parser usa `--permission`. Sin él, toda lectura de PDF responde 503.
- [ ] **G3. Región de las funciones** en la UE (`fra1`), junto a la base de datos.

## H. Infraestructura y riesgos aceptados que se mitigan en destino

### H0. Compatibilidad con Vercel Functions (documentación consultada el 2026-12-04)

Fuentes: `vercel.com/docs/functions/limitations`, `/functions/runtimes/node-js/node-js-versions`, `/fluid-compute`,
`/functions/runtimes/node-js`.

| Requisito del código | Vercel | Estado |
|---|---|---|
| Node >= 24 (`engines`) | 22.x, 24.x y 26.x (26.x por defecto); `engines.node` elige la versión | ✅ |
| Subproceso por PDF (`fork`) con `--permission` | No documentado ni prohibido ("support all Node.js APIs") | ⚠️ probar (I5) |
| `mkdtemp` en el directorio temporal | No documentado en estas páginas | ⚠️ probar (I5) |
| Subidas de hasta 20 MB (`MAX_BYTES`) | **Cuerpo máximo 4,5 MB** | ✅ resuelto (2026-12-05): subida directa a Storage con URL firmada; el análisis previo, hasta 4 MB |
| Ver el PDF original (`/api/documents/[id]/file`) | **Respuesta máxima 4,5 MB** salvo streaming | ✅ resuelto (2026-12-05): streaming desde Storage (confirmar en I5) |
| Salida de red denegada para el hijo (riesgo "red") | Sin control de salida para Functions (solo Vercel Sandbox tiene política de red) | ❌ aceptar por escrito |
| Espacio de PID propio (riesgo A2) | No configurable | ❌ aceptar por escrito |
| Memoria: Next + 2 lecturas (~0,5 GB cada una como máximo) | 2 GB por defecto, 4 GB en Pro | ✅ con margen justo |
| Turnos y frecuencia por proceso | Fluid (por defecto) comparte instancia entre peticiones concurrentes: el turno por proceso sigue valiendo; varias instancias multiplican el límite (H2) | ⚠️ |
| Descriptores de archivo | 1024 compartidos entre ejecuciones concurrentes | ✅ (2 lecturas x 4 tuberías) |

- [x] **H0a. Tamaño de subida** (2026-12-05): el navegador sube el original directamente a Supabase Storage con una URL firmada (`/api/documents/sign`); el servidor lo descarga, lo verifica y lo registra. El análisis previo (sin guardar nada) admite hasta 4 MB; por encima se rellena a mano (decisión del propietario).
- [x] **H0b. Ver el original** (2026-12-05): streaming desde Storage con la sesión del usuario, sin URL firmada (no queda un enlace válido en el historial).
- [ ] **H0c. Probar en una preview** (sin datos reales) que el `fork` con `--permission` y el `mkdtemp` funcionan: I5. Si fallan, el parser responde 503 `parser_unavailable` (no hay fallo silencioso).

- [ ] **H1. Rastreo de archivos**: el paquete incluye `src/services/extraction/*.mjs` y `pdfjs-dist/legacy/build` (`outputFileTracingIncludes`). Comprobar con I5 que el parser funciona desplegado.
- [ ] **H2. Frecuencia y turnos del parser en memoria por instancia** (`src/lib/rate-limit.ts`): con varias instancias, el límite de 10/min por usuario se multiplica. El presupuesto de tiempo de lector sí es compartido (Postgres). Decidir si se acepta para el MVP o se mueve a un almacén compartido.
- [ ] **H3. Subproceso del parser** (riesgos A2 y red): idealmente contenedor con espacio de PID propio y salida de red denegada. En Vercel Functions no es configurable (ver H0): **aceptar por escrito, elegir otro destino o mover solo la lectura a un aislamiento con red denegada** (p. ej. Vercel Sandbox; comprobar antes su región UE, coste y latencia).
- [ ] **H4. CSP**: si se endurece, añadir `https://challenges.cloudflare.com` a `script-src` y `frame-src`, y el origen de Supabase a `connect-src` (la subida directa hace `PUT` a Storage desde el navegador).
- [ ] **H5. Bedrock UE**: no configurar credenciales AWS antes del Gate 1; luego verificar modelo, región única `eu-west-1` y entrada PDF.

## I. Pruebas en staging (antes de producción)

- [ ] **I1. Arranque**: el log no muestra errores de `instrumentation` (alta cerrada, captcha, variables).
- [ ] **I2. Alta**: crear cuenta → "Cuenta creada. Inicia sesión." → iniciar sesión.
- [ ] **I3. Hook**: 50 fallos de contraseña en una cuenta de prueba (desde la web: cada intento resuelve el captcha) → la contraseña correcta también se rechaza → tras recuperar la contraseña (I4) se entra.
- [ ] **I4. Recuperación**: pedir enlace → llega por el SMTP propio → abre `<APP_ORIGIN>/api/auth/callback` → nueva contraseña → las demás sesiones se cierran.
- [ ] **I5. Parser**: subir un PDF de nómina inventado (`tests/fixtures/`) → se analiza sin 503 (confirma `fork`, `--permission` y `mkdtemp` en Vercel). Subir uno de 6 MB desde el formulario → aviso "más de 4 MB", se registra y se ve entero (`/file` en streaming). Comprobar también que Storage acepta el `PUT` del navegador desde `APP_ORIGIN` (CORS).
- [ ] **I6. Captcha directo**: `POST /auth/v1/token?grant_type=password` sin `captcha_token` → `captcha_failed`.
- [ ] **I7. Límite de altas**: varias altas seguidas desde la misma IP → mensaje de límite.
- [ ] **I8. Limpieza de Storage**: en Vercel > Cron Jobs aparece `/api/cron/storage-cleanup`; ejecutarlo a mano ("Run") y ver `{"removed": n}` en los logs.

## J. Antes de abrir al público (no técnicos)

- [ ] **J1. Aviso de privacidad completo** (nDSG/RGPD): Cloudflare (EE. UU.) recibe IP y datos del navegador; base de la transferencia (Swiss-U.S. DPF). Hoy solo hay una línea bajo el widget.
- [ ] **J2. Revisión jurídica** de la interpretación de las reglas, la ventana de cobertura 2026 y los apuntes residuales tras la supresión (pendientes en `MEMORY.md`).
- [ ] **J3. Decisiones del propietario**: CGNAT (M3), confirmación de email (N7), 10 peticiones/min para subidas en lote.
- [ ] **J4. Aprobación expresa del Gate 1** registrada en `MEMORY.md`.
