# Changelog

## Gate 1 — porcentaje de subida (2026-12-09, sin publicar)
- EARS-DOC-001: el formulario de documentos muestra la fase y el porcentaje al enviar el archivo para leerlo y al subirlo a Storage (`sendWithProgress`, XMLHttpRequest); la lectura y el registro en el servidor muestran una barra indeterminada. Textos DE/EN/ES.

## Gate 1 — subida directa a Storage (2026-12-05, sin publicar)
- EARS-DOC-001: el original va del navegador a Supabase Storage con una URL firmada (`/api/documents/sign`); el servidor lo verifica (hash, tipo, tamaño) y lo registra. Ninguna ruta de subida recibe ya el archivo en el cuerpo (límite de 4,5 MB de Vercel).
- Ver el original en streaming desde Storage. Análisis previo hasta 4 MB (aviso en DE/EN/ES por encima).
- Revisión Opus aplicada: el registro no borra rutas ya registradas (M1); la confirmación exige nombre = hash y tipo real (M2); originales inmutables en Storage, también ante URLs firmadas con upsert (B1, trigger).
- B2: en Storage solo nombres `<usuario>/<sha256>.<ext>`, tope de 20 objetos sin registrar por usuario y limpieza diaria de huérfanos de más de 24 h (cron de Vercel con `CRON_SECRET`).
- M3: el cron de limpieza reclama los objetos en la base de datos antes de borrarlos (mismo bloqueo por usuario que el alta de documentos): un registro ya no puede colarse y dejar un documento sin archivo (migración `20261206030000_orphan_claims.sql`).
- A1: solo el backend (service_role) registra documentos; `authenticated` ya no inserta en `documents` ni cambia `storage_path`, `source_type`, `user_id`, `id` ni `created_at` (migración `20261206020000_documents_server_registration.sql`). `finalizeUpload` inserta con el cliente admin y el `user_id` de la sesión.

## Gate 1, bloqueador 2 — presupuesto de lector compartido (2026-12-04, sin publicar)
- EARS-SEC-002: presupuesto de tiempo de lector por usuario, IP y subred en Postgres (`abuse_charges`, migración `20261204000000_abuse_budget.sql`, solo service_role, claves HMAC, 1 h). Reserva atómica de 15 s al entrar (`abuse_budget_take`, bloqueo por clave) y ajuste al tiempo real fuera del turno (`abuse_budget_settle`, plazo 2 s). 429 `parser_budget` con `Retry-After` exacto; la subida guarda sin análisis.
- Registro: alta pública de Supabase cerrada (`enable_signup = false`); las cuentas las crea el servidor (`admin.createUser`) tras el límite de 5/h por IP y 20/h por subred. IP solo desde `TRUSTED_IP_HEADER`.
- Producción exige `TRUSTED_IP_HEADER` y `ABUSE_KEY_SECRET` (>= 32): sin ellos el servidor no arranca (`src/instrumentation.ts`).
- Re-auditoría Opus (N1-N3): la exigencia se extiende a previews de Vercel y a `next start`; el arranque comprueba que el alta pública de Supabase está cerrada; sin IP válida el alta se rechaza.
- Inicio de sesión: límite propio de intentos fallidos (15 min: 50 por cuenta, 20 por IP, 100 por subred), porque Supabase solo ve la IP del servidor; mensaje `too_many` en DE/EN/ES.
- Hook de Supabase "Password Verification Attempt": 50 fallos por cuenta en 15 min bloquean también `POST /auth/v1/token` directo (migración `20261205000000_password_hook.sql`).
- Recuperación de contraseña por email (`/forgot`, `/reset`, `/api/auth/callback`, PKCE): límite por dirección, IP y subred; solo una sesión reciente del enlace fija la contraseña; levanta los bloqueos de fuerza bruta y cierra las demás sesiones. Textos DE/EN/ES.
- Vida de los tokens: access token de 15 min (`jwt_expiry = 900`) y enlace del email de 30 min (`otp_expiry = 1800`).
- Captcha Cloudflare Turnstile en inicio de sesión, registro y recuperación: exigido por Supabase Auth en sus endpoints públicos y comprobado por el servidor en el registro; tras registrarse se inicia sesión. Claves obligatorias fuera de `next dev`.

## Gate 1, bloqueador 1 — correcciones de la auditoría Opus (2026-12-01, sin publicar)
- C1: el hijo corre con `cwd` en un directorio temporal vacío (un worker del hijo leía `.env.local`). A1: `--no-experimental-sqlite`.
- M1: `unavailable` (503 `parser_unavailable`) para fallos de arranque o de configuración. M2/M3: decisión en `close`, SIGABRT = memoria, turno liberado con el hijo muerto. M4: respuesta del hijo validada con Zod, un solo mensaje.
- Riesgos residuales aceptados y documentados: señales entre procesos del mismo usuario (A2) y red del hijo.

## Gate 1, bloqueador 1 — subproceso por lectura (2026-12-01, sin publicar)
- EARS-SEC-002: turno de lectura ocupado = 503 con `Retry-After` (429 solo para la frecuencia); la subida espera hasta 20 s por turno frente a 5 s del análisis.
- EARS-SEC-002: cada PDF se lee en un subproceso efímero (`child_process.fork` de `pdf-child.mjs`) con modelo de permisos de Node 24 (lectura solo de arranque, vigilante, tarea y pdf.js; sin escritura ni procesos hijos), entorno vacío y montón limitado. Sustituye al `worker_thread`. **Requiere Node >= 24** (`engines` y README).
- Vigilante dentro del hijo (hilo propio, 50 ms): corta con SIGKILL si su RSS crece más de 384 MB o pasa el plazo duro de 12 s, y deja una marca en una tubería para que el padre lo distinga de un fallo (en Windows SIGKILL llega como código 1). El padre mata al hijo en `finally` y a los 10 s.
- Contrato: el exceso de memoria (RSS, montón, aborto) es 413 `parse_memory`; el tiempo, 503 con `Retry-After`; se elimina `overloaded`/`parser_unavailable`.

## Sprint Pre-Gate 1 (2026-11-29, sin publicar)
- EARS-SEC-002: el PDF se lee en un `worker_thread` nuevo por documento (montón 128/32 MB, corte a 10 s, vigilancia de memoria). Es protección de recursos del proceso, no un sandbox de seguridad.
- EARS-SEC-002: 10 peticiones por minuto, usuario y ruta de lectura; 2 lecturas simultáneas y 1 por usuario; 429 con `Retry-After`.
- EARS-DOC-002: errores de lectura tipados sin detalles internos (503 si faltan recursos o se agota el tiempo; 413/422 si es el documento), con aviso en DE/EN/ES; un PDF corrupto ya no devuelve una propuesta vacía.
- React #418 en Historial y Permiso corregido: las listas grandes son Client Components que reciben datos; el provider serializa los hijos antes que los mensajes; zona horaria fija `Europe/Zurich`.

## Fase 3.1 — Correcciones de la auditoría (2026-11-28)
- EARS-LEG-002: la Kündigung, los vínculos y los contratos registrados después solo pueden acortar una vigencia; un Einsatzvertrag indefinido termina al empezar la siguiente misión y no cubre otra empresa de destino.
- EARS-SEC-002: el reviewer no recibe los datos del solicitante; topes de longitud y no vacío en la base; confirmación masiva atómica (`consolidate_entries`); migración `20261128010000_gate0_audit.sql`.
- EARS-SEC-001: el PDF ya no se bloquea con textos enormes y descarta caracteres invisibles y bidi.
- Fixtures reescritas con datos claramente ficticios; botones de escritura inactivos hasta la hidratación.

## Fase 3.1 — Mejoras del Gate 0 (2026-11-28, sin publicar)
- EARS-DOC-001 / LEG-002: contratos indefinidos (`unbefristet`, `Periodo hasta` opcional) y nuevo documento `termination_notice` (Kündigung) que cierra la vigencia del contrato vinculado, calculada al leer.
- EARS-DOC-002 / LEG-001: parser de nóminas de agencias de trabajo temporal (GAV Personalverleih), contratos y Kündigung; conceptos nuevos `dreizehnter`, `feiertag`, `ferien_rueckbehalt` y `zulage` (nunca horas); empleador y dirección desde cabecera o pie; aviso de PDF escaneado.
- EARS-DOC-001: empresa de destino y referencia de misión heredadas del contrato confirmado del mismo empleador.
- EARS-DOC-002: "Guardar y confirmar todas las líneas válidas"; sin selector manual cuando ya hay cruce automático.
- EARS-LEG-002: un contrato de trabajo de la propia misión ya no marca modalidad mixta.
- EARS-SEC-001: expediente PDF rediseñado (tablas y totales por empleador, "Seite X von Y", sin títulos huérfanos) y cartas rellenadas con datos opcionales del solicitante y dirección del empleador.
- EARS-SEC-002: migración `20261128000000_gate0_fixes.sql`; la supresión vacía también la dirección del empleador.

## Fase 3 (2026-11-27, sin publicar)
- EARS-LEG-002 / FLT-001: cruce automático de contratos con nóminas y vínculo manual (`document_links`, con RLS y supresión).
- EARS-DOC-001/002: parser PDF local y gratuito (`local-parser`, predeterminado); pre-rellena la subida y propone todas las líneas.
- EARS-DOC-002 / FLT-003: Confirmar, Editar, Descartar y Corregir (Storno) en la tabla del Historial.
- EARS-LEG-003: pantalla de perfil de permiso (de/en/es).
- EARS-SEC-001: idioma del expediente independiente del de la interfaz.
- Diseño: navegación con página activa, insignias de estado, tarjetas y vista móvil.
- Correcciones de la auditoría Opus del parser (bloqueo por PDF preparado y valores mal leídos).

## Fase 2 — Irlanda (2026-11-27)
- EARS-SEC-002: `bedrock-eu` pasa a `eu-west-1` en región única, con lista cerrada de modelos y nuevo texto y versión de consentimiento.
- Modelo predeterminado del extractor europeo: `anthropic.claude-sonnet-5-5`.

## Fase 2 — Ajustes del propietario (2026-11-27, sin publicar)
- EARS-LEG-005: la conclusión ALV y el PDF desglosan la modalidad por empleador cuando hay varios.
- EARS-SEC-001: PDF con DejaVu Sans embebida.
- EARS-DOC-002 / SEC-002: proveedor `bedrock-eu` (Frankfurt) con consentimiento explícito registrado; preparado pero bloqueado hasta confirmar el enrutado.
- Revisión focalizada: sin registro ni redirecciones en el cliente del proveedor; certificados médicos rechazados antes del consentimiento; E2E del consentimiento.

## Fase 2 — Bloque C (2026-11-27, sin publicar)
- EARS-FLT-002: validación estricta de fechas y UUID; prorrateo opcional por días naturales.
- EARS-SEC-001: expediente PDF generado en servidor y borrador de carta para la Arbeitgeberbescheinigung, tras aceptar el aviso.
- Flujo E2E completo y revisión final de seguridad: fecha de registro fijada por el servidor, subidas bloqueadas tras la supresión, extracción externa bloqueada en código, cookie httpOnly y cabeceras anti-clickjacking.

## Fase 2 — Bloque B (2026-11-27, sin publicar)
- EARS-SEC-002: Supabase Auth con rutas protegidas en de/en/es; solo se admite Supabase local.
- EARS-DOC-001: subida real a Storage privado, tipo por cabecera, SHA-256 en servidor, sin nombre de archivo.
- EARS-DOC-002: `DocumentExtractor` (simulado y Claude) y revisión humana con resaltado; los apuntes nacen `proposed`.

## Fase 2 — Bloque A (2026-11-27, sin publicar)
- EARS-LEG-002: la puerta ALV distingue empleo temporal y directo; nuevo tipo `arbeitsvertrag`.
- EARS-SEC-002: acceso del reviewer por recurso (`case_review_grants`), con expiración, revocación y lectura auditada.
- EARS-SEC-002: `erase_user_data` y servicio de supresión (base de datos, Storage, Auth y su registro).
- Correcciones de la auditoría Opus: email/IP en el registro de Auth, carrera con la supresión, ruta reservada, rastro de consentimiento.

## [Sin publicar] — Fase 1 (2026-11-27)

| Tarea | EARS | Implementación | Tests |
|---|---|---|---|
| T1 | DOC-001, LEG-005 | `src/domain/schemas.ts` | `tests/unit/schemas.test.ts` |
| T2 | SEC-002 | `supabase/migrations/` | `supabase/tests/`, `tests/rls/` |
| T3 | FLT-002 | `src/domain/ledger/period.ts` | `period-filter.test.ts` |
| T4 | FLT-003 | `src/domain/ledger/net.ts` | `storno.test.ts` |
| T5 | LEG-001 | `src/domain/rules/concepts.ts` | `concepts.test.ts` |
| T6 | LEG-002 | `src/domain/rules/contract-gate.ts` | `contract-gate.test.ts` |
| T7 | LEG-003 | `src/domain/rules/permits.ts` | `permits.test.ts` |
| T8 | LEG-004, LEG-005 | `src/domain/rules/registry.ts` | `normative-guard.test.ts` |
| T9 | FLT-001, DOC-003 | `filters.ts`, `guidance.ts`, `src/app/` | `history-ui.test.ts`, `history.spec.ts` |
| T10 | SEC-001 | `src/domain/export/dossier.ts`, `export-form.tsx` | `history-ui.test.ts`, `export.spec.ts` |

### Fuentes oficiales y verificación unificada (EARS-LEG-005)
- [x] Revisión de enlaces ELI completada: sustituyen a la portada de Fedlex. En el endpoint oficial de datos de Fedlex, cada ELI corresponde a su número SR y no consta fecha de derogación; no se revisó el texto legal.
- `alv.evidence` y `permit.third_country`: `legal_review_pending: false`. `permit.eu_efta` también (ELI del FZA confirmado por el propietario).
- Aviso general en toda conclusión (DE/EN/ES): la interpretación y la cobertura 2026 son orientativas y sujetas a revisión jurídica.
- La capa 4 enlaza cada norma citada. Nuevo script `npm run verify`. Test: `registry-sources.test.ts`.

### Verificación híbrida en 3 niveles (EARS-DOC-001/002, LEG-002/003, SEC-002)
- Estados `self_declared`, `document_backed`, `officially_verified` (sustituyen a `verified`, que se degrada a `self_declared`).
- Rol `reviewer`; el usuario ya no puede marcar `officially_verified`, `back_side_verified` ni `work_authorized`.
- SHA-256 calculado en backend (`confirmDocument`) con bloqueo de duplicados.
- ALV: nuevo estado `ORIENTACION_CONDICIONADA` ("Respaldado por documento adjunto, pendiente de verificación oficial").
- Tras la segunda revisión Opus: sin autodeclaración con archivo, firma de archivo comprobada, verificación oficial solo desde documento respaldado, apuntes solo sobre documentos confirmados, `reviewer` exige identidad.
- Migración `20261127020000_verification_tiers.sql`. Tests: `verification.test.sql`, `verification-tiers.test.ts`, `verification-flow.test.ts`. Salida: `docs/evidence/tiers-*.txt`.

### Endurecimiento tras la auditoría (subagente Opus)
Documentos y apuntes nacen pendientes; evidencia congelada; correcciones restringidas; auditoría con actor y append-only; unidades y duplicados controlados. Tests: `hardening.test.sql`, `audit-findings.test.ts`.

La salida de los tests (rojo y verde) está en `docs/evidence/`. El aislamiento con JWT reales (`tests/rls/`) se escribió después de la migración: es verificación, no TDD. Igual los casos de aislamiento añadidos al final (B/anon sobre el libro mayor y Storage; A sobre su original).

Desviaciones de proceso: `MEMORY.md` se actualizó una vez al final y no por bloque; T3–T8 fueron un solo ciclo rojo/verde; la migración de T2 llegó después de T3–T8 (descarga de imágenes); typecheck y lint se ejecutaron por primera vez tras T10.
