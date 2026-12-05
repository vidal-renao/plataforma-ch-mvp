# Decisiones y desviaciones — Fase 3

## T3.1 Cruce contractual
- El cruce automático (mismo empleador, periodo **solapado**, contrato confirmado) alimenta el historial y la ficha. La puerta ALV sigue exigiendo cobertura **completa** del devengo: solapar no basta.
- El empleador se compara sin distinguir mayúsculas, espacios ni forma Unicode (también en la puerta ALV). Nombres distintos ("Temporär AG" y "Temporär AG Basel") siguen sin cruzarse.
- Vínculo manual en tabla aparte (`document_links`): los documentos confirmados siguen congelados. **No cuenta como prueba en la puerta ALV**; solo ordena el historial. Decisión revisable por el propietario.
- Un `arbeitsvertrag` puede ser de plazo fijo: no se etiqueta como indefinido.

## T3.2 Parser local
- `local-parser` es el predeterminado. Usa pdf.js en Node, sin red. Sin OCR: PDF escaneados, imágenes y correos no producen datos.
- Patrones en alemán. La confianza es heurística. Probado solo con documentos inventados: **sin validar con nóminas reales**.
- Prefiere omitir a inventar: sin fecha de pago no se crea propuesta; deducciones, totales, objetivos, complementos, Nachzahlung y correcciones se ignoran.
- La subida crea propuestas solo si el usuario declara `lohnabrechnung`. Nunca confirma.
- Con `bedrock-eu` no hay análisis automático: cada envío exige consentimiento.

## T3.3 Acciones por fila
- Storno y Nachzahlung nacen `proposed` y se confirman aparte (la base de datos no admite otra cosa).
- "Confirmar" desde la tabla confirma también el documento de origen, como en la ficha: sus metadatos quedan congelados.
- La corrección se asocia al documento del asiento original, no a una nómina posterior.

## T3.4–T3.6
- Un perfil de permiso por usuario, sin historial. La restricción por unicidad no está en la base de datos.
- El idioma del documento exportado se elige aparte; la carta sigue en alemán.
- Diseño sin emblemas ni logotipos oficiales.

## Auditoría por subagente Opus (2026-11-27)
- **Alto (corregido):** un PDF preparado bloqueaba el servidor por retroceso de expresiones regulares. Se recorta el texto y se corrigió la expresión.
- **Medio (corregido):** el parser tomaba códigos de Lohnart, importes de columnas vecinas y fechas parciales como valores.
- **Medio (mitigado, no resuelto):** un PDF comprimido hostil puede consumir CPU y memoria. Límites: 10 páginas, 5000 trozos y 5 s comprobados entre bloques. **Antes de Gate 1:** aislar el análisis en un `worker_thread` con límite de memoria y limitar la frecuencia.
- **Bajo (aplicado):** `isEvalSupported: false`.
- Las correcciones **no se han reauditado**. El agente no revisó la exportación, el perfil de permiso ni el diseño, y no ejecutó Playwright ni pgTAP.

## Fase 3.1 (Gate 0, T3.7–T3.10)
- Indefinido es una marca (`open_ended`), no un tipo: un Einsatzvertrag indefinido sigue siendo contrato de misión.
- La Kündigung no modifica el contrato (evidencia congelada): el fin efectivo se calcula al leer. Convención: `period_start` = fecha de la carta, `period_end` = fecha efectiva.
- Sin vínculo, la carta cierra todos los contratos del mismo empleador ya empezados en la fecha efectiva. Un vínculo solo elige entre indefinidos del mismo tipo y empleador; los demás vínculos se ignoran. Vincular o subir documentos nunca amplía una cobertura.
- Una carta también acorta un contrato de plazo fijo, nunca lo alarga.
- Un Einsatzvertrag indefinido termina la víspera de la siguiente misión del mismo empleador, y no cubre documentos con otra empresa de destino o referencia. Conservador: dos misiones simultáneas dejan apuntes pendientes.
- La confirmación masiva es una transacción (`consolidate_entries`, SECURITY INVOKER): un segundo envío con la lista antigua no hace nada.
- El reviewer no recibe los datos del solicitante; sí la dirección del empleador del documento concedido.
- La cobertura ALV sigue exigiendo cubrir todo el devengo. Si un apunte queda fuera del contrato (p. ej. nómina mensual de un contrato empezado a mitad de mes), el Einsatzvertrag sigue pendiente.
- Un `arbeitsvertrag`/`unbefristet` con empresa de destino o solapado con un Einsatzvertrag confirmado no cuenta como empleo directo.
- "Basislohn" en tabla con horas se registra como `normalstunden` (coincide con "Total Stunden").
- `Ferienentschädigung` entre paréntesis, o igual a "Rückbehalt Ferienguthaben", es `ferien_rueckbehalt` (devengado, no pagado).
- `Verpflegungsspesen` (dietas exentas) no generan apunte.
- La fecha de liquidación, si no consta fecha de pago, es la de emisión de la nómina (confianza 0,6).
- PDF escaneados: solo aviso; no hay OCR.
- La confirmación masiva no recrea desde la lectura una propuesta editada; las correcciones se confirman una a una.
- Documentos registrados antes de esta fase están congelados: para beneficiarse de la nueva clasificación hay que registrarlos en una cuenta limpia o tras la supresión.
- Las fechas anteriores a 2026 siguen dando `INDETERMINADO` (sin cobertura normativa).
- Auditoría independiente (subagente Opus) del commit de la fase: 2 hallazgos altos y 3 medios corregidos; **las correcciones no se han reauditado**.

## Sprint Pre-Gate 1
### Parser aislado
- Un worker nuevo por documento (sin pool): montón limpio en cada lectura. Es JavaScript plano (`pdf-worker.mjs`) cargado desde disco.
- **Es protección de recursos del proceso, no una barrera de seguridad ni un sandbox**: el worker comparte proceso y puede leer archivos del proyecto (incluidos los de entorno), abrir conexiones y lanzar procesos. Vaciar `env` y anular `fetch` son precauciones, no un aislamiento.
- El corte del vigilante y el de tiempo responden 503 con `Retry-After`; el montón agotado o un archivo demasiado grande, 413; corrupto o cifrado, 422.
- Límites: `maxOldGenerationSizeMb` 128, `maxYoungGenerationSizeMb` 32, `stackSizeMb` 4, corte a 10 s (8 s internos), crecimiento de memoria residente máximo 384 MB, archivo máximo 20 MB, 10 páginas.
- `resourceLimits` no cuenta los ArrayBuffer, por eso el vigilante. Es de todo el proceso: cualquier carga del proceso (otra lectura, subidas, exportación) puede hacer fallar una lectura legítima con 503, y su corte es poco preciso.
- En la subida un fallo de lectura devuelve 201 con `parse_error` (el documento ya está guardado), no 503/413/422.
- Frecuencia: 10/min por usuario en cada ruta (`upload`, `analyze`, `extract`). **Revisable por el propietario**: subir 13 nóminas seguidas o abrir más de 10 revisiones en un minuto da 429.
- Sin respaldo por IP: las tres rutas exigen sesión y el 401 llega antes de leer el cuerpo.
- Cuentas y turnos en memoria de cada instancia: antes de desplegar hace falta un almacén compartido.

### React #418
- Observado: en el payload RSC, elementos HTML con un hijo aplazado (`$L…`): el `<div>` de las cuatro capas y su lista, y el hijo de `<body>`. La pila de componentes del error terminaba en ese `<div>`. Solo fallaban Historial y Permiso (19 de 80 recorridos).
- Hipótesis: la versión de React incluida en Next 15.5.29 (19.2.0-canary) pierde el cursor de hidratación si el trozo aplazado aún no está disponible.
- No había fechas, importes ni lecturas del navegador implicados.
- Pendiente, distinto del #418 y anterior a este sprint: el inicio de sesión se queda a veces en `/es/login` pese a la respuesta 303. En 300 intentos alternados: 1 sin los cambios, 1 con ellos.
- La guarda es `tests/e2e/hydration.spec.ts` (condición determinista sobre el payload). El arreglo del provider depende del orden de serialización de las props: revisar al actualizar Next.

## Gate 1, bloqueador 1: subproceso por lectura (2026-12-01)
- Sustituye al `worker_thread`. Un `fork` de `pdf-child.mjs` por documento; el padre lo mata con SIGKILL en `finally`. **Requiere Node >= 24** (`engines`, README): el modelo de permisos `--permission` es estable desde esa versión; el destino debe cumplirlo.
- Permisos del hijo: lectura solo de `pdf-child.mjs`, `pdf-watchdog.mjs`, la tarea y `node_modules/pdfjs-dist/legacy/build`; sin escritura, sin procesos hijos. Probado desde el hilo principal. **Corrección de la auditoría (C1):** el primer commit afirmaba que ningún worker del hijo ganaba permisos de disco; era falso: con `--allow-worker` un worker creado por el hijo leía todo el árbol del cwd (incluido `.env.local`). Ahora el hijo corre con `cwd` en un directorio temporal propio, vacío y único por lectura (`mkdtemp`), borrado al terminar; hay un test con un worker que intenta leer el proyecto.
- `--allow-worker` existe solo para el vigilante (pdf.js en Node ejecuta su "worker" falso en el mismo hilo). Efecto: el código que procesa el PDF también podría crear workers; por eso el cwd vacío (C1).
- `--no-experimental-sqlite` (A1): `node:sqlite` creaba y adjuntaba archivos de base de datos aunque no hubiera permiso de escritura.
- Sondeo del RSS de otro PID descartado: en Windows exige lanzar `tasklist` (170-460 ms) o PowerShell (~2,4 s). El vigilante vive en el hijo (hilo propio, cada 50 ms); no lo detiene un bucle síncrono del hilo principal.
- En Windows, `process.kill(pid, "SIGKILL")` sobre uno mismo llega al padre como código 1 sin señal, igual que una excepción. Por eso el vigilante escribe una marca (`M` memoria, `T` plazo) en la tubería 3 antes de matarse. Sin marca y sin respuesta: aborto por montón agotado (código 134 o "heap out of memory" en stderr) = `memory`; cualquier otra salida = `failed`. El arranque envía los fallos no capturados por IPC y sale con código 2.
- Contrato: 413 `parse_memory` para exceso de RSS, montón agotado o aborto; 503 solo por tiempo (el padre a 10 s, el vigilante a 12 s si el padre desaparece). Se eliminan `overloaded` y `parser_unavailable`.
- Límites: montón 128 MB y crecimiento de RSS 384 MB sobre el arranque del hijo. El RSS ya incluye el montón: el techo real por hijo es base (~60 MB) + 384 MB + lo reservado entre dos sondeos (medidos picos de 486-541 MB). Con 2 lecturas simultáneas, ~1,1 GB en el peor caso, más unas 3 copias de 20 MB por lectura en el padre (cuerpo, `Uint8Array`, búfer IPC).
- Turnos (2 globales, 1 por usuario, sin cambios): sin turno a tiempo responde 503 con `Retry-After: 5` (`busy`); el 429 queda solo para la frecuencia. La subida, que ya guardó el documento, espera hasta 20 s por turno; el análisis manual, 5 s.
- Validado con los 51 PDF del Gate 0 (solo lectura): 41 con texto y 10 escaneados, sin cortes por tiempo ni memoria; mediana 595 ms, máximo 1,2 s por lectura (el arranque del proceso cuesta unos 0,4 s más que el worker). Un PDF de 19,9 MB: 0,6 s.
- Sin reauditar: este cambio no ha pasado por auditoría independiente.

### Correcciones de la auditoría Opus (2026-12-01)
- C1 (cwd vacío) y A1 (`--no-experimental-sqlite`), arriba. Cada una con test que falla al quitar la corrección.
- M1: el arranque envía `ready` por IPC. Un hijo que muere antes (Node sin `--permission`, archivo ausente, `fork` fallido, sin directorio temporal) o al que mata el sistema por señal sin marca es `unavailable`: 503 `parser_unavailable` con `Retry-After`, no 422. Falta de la tarea o de pdf.js en el paquete también.
- M2/M3: la lectura se decide en `close` (proceso muerto y tuberías vaciadas), no en `exit`. SIGABRT cuenta como memoria (413). La promesa, y con ella el turno, solo se resuelve con el hijo ya muerto y su cwd borrado (si no muere en 3 s tras el SIGKILL se libera igualmente). Una respuesta que ya había llegado no se convierte en timeout (B6).
- M4: la respuesta del hijo se valida con Zod (forma, tipos, longitudes, máx. 50 000 filas) y solo cuenta el primer mensaje; un segundo mensaje o un formato inválido es `failed` (422). **Límite:** la deserialización ocurre antes de validar; el tope de ese riesgo es el plazo y el vigilante de memoria del hijo.
- Tests: lista exacta de variables de entorno del sistema (B2); manejador de error en stderr (B4).

### Riesgos residuales aceptados (decisión del propietario, 2026-12-01)
- **A2, señales entre procesos:** el modelo de permisos de Node no cubre `process.kill`: el hijo puede enviar señales a cualquier proceso del mismo usuario del SO (verificado: tumbó al padre). Requiere ejecutar código dentro del hijo (explotar pdf.js). **Se acepta como riesgo de arquitectura**; mitigación en destino: ejecutar el servicio en contenedor, con un usuario del SO sin otros procesos relevantes o con espacio de PID aparte.
- **Red:** el hijo (y sus workers) conserva acceso a la red; un pdf.js comprometido podría exfiltrar lo que lea (con C1 corregido, solo el PDF en proceso). **Se acepta**; mitigación en destino: política de red de salida denegada para el servicio o el contenedor.
- **B1:** Windows no cuenta memoria reservada sin tocar; no la ve el vigilante. Irrelevante en Linux con límites de cgroup.
- Pendientes menores: B5 (un documento lento de forma determinista da 503 reintentable) y B7 (`ParseOptions.script` y `extraExecArgv` son opciones de test exportadas; hoy ningún llamante las pasa); M2 no se ha ejecutado en Linux.

## Gate 1, bloqueador 2: presupuesto de lector por usuario, IP y subred (2026-12-04)
- Decisión del propietario: almacén compartido en Postgres (opción 1), cabecera `x-vercel-forwarded-for`, cifras propuestas. Cierra también el pendiente de almacén compartido **para este límite**; la frecuencia (10/min) y los turnos siguen en memoria por instancia.
- Ventana deslizante de 10 min: 60 s por usuario, 180 s por equipo (IPv4 /32, IPv6 /64), 600 s por subred (/24, /48). Revisables.
- **Reserva y ajuste** (corrige la primera versión, que comprobaba y cobraba por separado y dejaba pasar ráfagas simultáneas): al entrar en la ruta (en el análisis, antes de leer el cuerpo; en la subida, después de guardar el documento), `abuse_budget_take` reserva de forma atómica 15 s (lo más que puede durar una lectura: 10 s + 3 s de gracia + margen) en todas las claves, con un bloqueo por clave (`pg_advisory_xact_lock`), y solo si caben en todas. Al terminar, `abuse_budget_settle` la sustituye por el tiempo real que la lectura ocupó un turno global, medido por el padre, con cualquier resultado; 0 si no llegó a leer. Comprobado con 30 reservas simultáneas contra Postgres (pasan exactamente las que caben) y 10 guardas simultáneas en memoria.
- El ajuste corre fuera del turno global y con plazo de 2 s: una base lenta no retiene el lector. Si falla, queda la reserva (mayor que el consumo real): el error es a favor del límite. Consecuencias aceptadas: con lecturas en cola, un usuario puede ver 429 antes de gastar de verdad 60 s (reservas aún no ajustadas), y su `Retry-After` se calcula como si las reservas fueran consumo real (puede decir 600 s cuando cabría en ~15 s). Si `take` vence en el cliente (2 s) pero Postgres llega a confirmar, la reserva de 15 s queda cobrada y el usuario recibe 503: error a favor del límite.
- Respuestas: 429 `parser_budget` con `Retry-After` exacto (cuándo caduca lo suficiente); la subida guarda igual (201) y devuelve `parse_error: parser_budget`; con proveedor externo no se cobra. Almacén caído o sin respuesta en 2 s: 503 `parser_unavailable` (cerrado).
- IP: solo de `TRUSTED_IP_HEADER` (última entrada no vacía, la del proxy; se rechazan `0.0.0.0`, `::`, `::1`, direcciones con zona `%` e IPv4-compatibles; la IPv4 de bucle local (127/8) se acepta; las IPv4 mapeadas cuentan como IPv4). Sin configurar (local, tests) no hay límite por IP ni subred: nunca un cubo común.
- **Fuera de `next dev` (cualquier despliegue de Vercel, previews incluidas, y cualquier `next start`) se exigen `TRUSTED_IP_HEADER` y `ABUSE_KEY_SECRET` propio (>= 32 caracteres)**, y al arrancar se comprueba en `/auth/v1/settings` que el alta pública de Supabase está cerrada (`disable_signup: true`; sin respuesta clara, no arranca). Sin todo ello el servidor no arranca (`src/instrumentation.ts`) y, por si acaso, cada ruta de lectura y el registro responden cerrado. Con la cabecera configurada pero sin IP válida, el alta se rechaza (el lector conserva el límite por usuario). En Vercel, `TRUSTED_IP_HEADER=x-vercel-forwarded-for`; con otro proxy, su cabecera reescrita, nunca `x-forwarded-for` tal cual. Los E2E usan una cabecera y un secreto solo de tests.
- Registro: el alta pública de Supabase está **cerrada** (`enable_signup = false`; en el proyecto remoto hay que desactivarla a mano, y el arranque lo comprueba). Las cuentas solo las crea la acción de servidor con `admin.createUser`, tras el límite propio (5 altas por hora y equipo, 20 por subred; se cobra el intento; almacén caído = alta rechazada); así no se puede saltar llamando a `/auth/v1/signup`. Como efecto, las cuentas nacen con el email confirmado.
- nDSG: las claves son HMAC: la base no guarda IP ni id en claro; lo de más de 1 h se borra en la siguiente reserva (sin tráfico, las filas antiguas permanecen hasta entonces; pendiente un borrado periódico). Por ser HMAC, `erase_user_data` no puede localizarlas; caducan solas en 1 h. Rotar `ABUSE_KEY_SECRET` reinicia todos los cupos.
- `abuse_charges` con RLS sin políticas y sin privilegios para anon/authenticated (ni sobre su secuencia). `abuse_budget_take` y `abuse_budget_settle` son SECURITY INVOKER, `search_path` vacío, validan sus argumentos y solo las ejecuta service_role (un usuario podría agotar cupos ajenos).
- Decisiones del propietario pendientes:
  - CGNAT y redes compartidas (M3): con 600 s por subred, una red móvil o una universidad comparten cupo; las cifras quedan como están hasta tener datos reales.
  - Confirmación por email o captcha en el registro de producción: hoy no hay ninguno (las cuentas nacen confirmadas). El límite por IP no frena a quien tenga muchas IP.
- Inicio de sesión (fuerza bruta): la acción de servidor llama a Supabase desde el servidor, así que su límite por IP ve la IP del servidor. Límite propio en el mismo almacén, ventana de 15 min: 50 intentos por cuenta (email normalizado, HMAC), 20 por equipo, 100 por subred. Se reserva el intento antes de llamar a Supabase y un acceso correcto lo devuelve: solo cuentan los fallos. Sin IP válida se limita solo por cuenta (una cabecera ausente no cierra el acceso a todos); almacén caído: acceso rechazado (cerrado). Mensaje propio `too_many` en DE/EN/ES. Riesgo aceptado: quien conozca un email puede bloquear esa cuenta 15 min con 50 intentos fallidos desde varias IP; el límite alto por cuenta lo encarece. Cifras revisables.
- **Camino directo a Supabase (revisión Opus, ALTO) — cerrado con el hook "Password Verification Attempt" (decisión del propietario, 2026-12-04):** la URL y la clave anon son públicas y `POST /auth/v1/token?grant_type=password` no pasa por la acción. GoTrue llama al hook (`public.hook_password_verification_attempt`, migración `20261205000000_password_hook.sql`) tras comprobar la contraseña, en los dos caminos: con 50 fallos en 15 min la cuenta rechaza todo intento, también el correcto, hasta que caducan; los intentos rechazados no alargan el bloqueo. Responde el mismo mensaje que una contraseña errónea (un bloqueo no revela que la cuenta existe); por eso, si el bloqueo viene del camino directo, el usuario de la web ve el error genérico. Tabla `auth_password_failures` solo para `supabase_auth_admin` (RLS, sin privilegios para la API ni service_role), retención máxima 1 h (la supresión nDSG hace un borrado lógico en Auth, así que la cascada no actúa: los fallos caducan solos en 1 h). Un evento sin cuenta se rechaza. Riesgo aceptado (revisión Opus, medio): quien conozca el email puede mantener la cuenta bloqueada indefinidamente con ~50 intentos cada 15 min, y la víctima solo ve el error genérico; la salida es la recuperación de contraseña (abajo). A medio plazo, captcha. Comprobado en local con 50 fallos directos (`tests/rls/password-hook.test.ts`). El propietario confirma (2026-12-04) que su plan de Supabase incluye el hook. **Antes de desplegar: activarlo en el proyecto remoto (Auth > Hooks) y probarlo en staging (50 fallos, luego la contraseña correcta rechazada)**; sin él, el camino directo vuelve a tener solo el límite por IP de Supabase.
- Además, ese límite de Supabase cuenta todos los accesos de la acción como de la IP del servidor: si es bajo en producción, unos pocos atacantes lo agotan para todos (y el usuario ve el error genérico). Revisar y subir su valor antes de Gate 1. En IPv6 un /48 deja 100 intentos de password spraying por ventana; no hay tope global de fallos (aceptado).
- **Recuperación de contraseña (decisión del propietario, 2026-12-04):** salida para quien quede bloqueado. `/[locale]/forgot` (pública) pide el enlace con `resetPasswordForEmail` (flujo PKCE: el enlace solo sirve en el navegador que lo pidió); la respuesta es la misma exista o no la cuenta. Límite propio por hora: 3 por dirección (spam a un tercero), 10 por IP, 30 por subred; cuentan también direcciones inexistentes. `/api/auth/callback` canjea el código (de la URL solo toma el idioma: sin redirección abierta) y lleva a `/[locale]/reset`, que **solo acepta una sesión abierta hace menos de 15 min por el enlace** (`amr` `otp`/`recovery`, verificada con `getClaims`): una sesión robada de un inicio de sesión normal no cambia la contraseña. Al guardarla se borran los fallos del hook (service_role solo puede borrar filtrando por cuenta, migración `20261205010000_password_recovery.sql`) y los de la acción para esa cuenta, y se cierran las demás sesiones. Revisión Opus (sin críticos) aplicada:
  - Sin oráculo de enumeración: cualquier error de Supabase al enviar (p. ej. su límite por usuario, que solo salta si la cuenta existe) se responde igual que un envío, y la respuesta dura al menos 1,5 s (el email solo se envía si la cuenta existe). En local `max_frequency = 60s`, como en producción; un test pide dos enlaces seguidos.
  - El destino del enlace es fijo fuera de `next dev`: `APP_ORIGIN` (obligatoria; sin ella no arranca), nunca la cabecera `Origin`. Con una lista de redirecciones laxa (comodines), un destino ajeno recibiría el código de la víctima.
  - `secure_password_change = true`.
- Riesgos residuales y pasos de despliegue de la recuperación:
  - **Supabase (Auth > URL Configuration): `site_url` = `APP_ORIGIN` y como redirección SOLO `<APP_ORIGIN>/api/auth/callback**`**, sin comodines ni entradas de localhost.
  - **SMTP propio antes de Gate 1**: el envío por defecto de Supabase tiene un límite de pocos emails por hora para todo el proyecto; dimensionar `email_sent` y `max_frequency` (60 s). `POST /auth/v1/recover` directo (clave anon) no pasa por el límite propio: solo frenan los de Supabase; sin SMTP propio, unos pocos actores agotan la cuota y nadie puede recuperar su cuenta. A medio plazo, captcha.
  - El control de sesión reciente es de la app: con un access token robado, `PUT /auth/v1/user` directo cambia la contraseña; `secure_password_change` solo exige reautenticación a sesiones antiguas (~24 h). Mitigan: cookies httpOnly y ningún cliente de Supabase en el navegador.
  - Tras el cambio se cierran las demás sesiones, pero los access token ya emitidos valen hasta `jwt_expiry`: **15 min** (decisión del propietario, 2026-12-04; el middleware los renueva en cada navegación). El enlace del email vale **30 min** (`otp_expiry`). **En el proyecto remoto hay que fijar ambos a mano** (Auth > Sessions / Email); `tests/unit/auth-config.test.ts` solo vigila el `config.toml` local.
  - El enlace solo sirve en el navegador que lo pidió (PKCE) y un segundo enlace invalida el primero; los escáneres de correo pueden consumirlo antes. La interfaz lo avisa.
- **Captcha: Cloudflare Turnstile (decisión del propietario, 2026-12-04)**, en el inicio de sesión, el registro y la petición del enlace de recuperación.
  - Supabase Auth lo exige en sus endpoints públicos (`[auth.captcha]`): `POST /auth/v1/token` y `/recover` directos con la clave anon ya no sirven sin un token válido. Cierra el spam de enlaces y encarece el bloqueo malicioso y la fuerza bruta distribuida.
  - El registro crea la cuenta con la API de administración (sin captcha de Supabase): el servidor comprueba el token con Cloudflare (`siteverify`, cerrado ante cualquier fallo) antes de crear nada. Como el token solo vale una vez, tras crear la cuenta la persona inicia sesión (decisión del propietario).
  - Fuera de `next dev` son obligatorias `NEXT_PUBLIC_TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET_KEY` (sin ellas no arranca); en producción se rechazan las claves de prueba de Cloudflare. En local y en E2E, las de prueba (públicas): `npm run verify` necesita internet (decisión del propietario: captcha real en local).
  - nDSG: Cloudflare (EE. UU.) recibe la IP y datos técnicos del navegador; las pantallas lo avisan en una línea. **Pendiente: aviso de privacidad completo** (la app no tiene) y valorar la base de la transferencia.
  - **Despliegue:** clave secreta real en Supabase (Auth > Bot protection, proveedor Turnstile) y las dos claves en Vercel; el dominio en el widget de Cloudflare.
  - Revisión Opus (sin críticos) aplicada:
    - M1: un captcha rechazado por Supabase devuelve la reserva del inicio de sesión y del enlace (`src/lib/auth-attempts.ts`); si no, bloquear una cuenta saldría gratis con tokens falsos. Solo se prueba en unitarios: en local la clave secreta de prueba de Cloudflare acepta cualquier token.
    - M2: al arrancar, una sonda comprueba que Supabase rechaza un inicio de sesión sin token (`captcha_failed`) y, en producción, también con el token de prueba (secreta de prueba). Si no, no arranca. La sonda no toca ninguna cuenta: GoTrue comprueba el captcha antes.
    - B3: las claves de prueba se rechazan en cualquier entorno de Vercel (una preview puede apuntar a la base productiva).
    - Tests de regresión: `/otp` y `/resend` directos sin captcha también se rechazan.
  - Notas: la clave pública se fija al compilar (`NEXT_PUBLIC_`): cambiarla exige recompilar; sin ella no se muestra el widget y nadie entra (cerrado). El script de Cloudflare corre en el mismo origen que el formulario (sin SRI posible): se confía en Cloudflare; si se endurece la CSP, añadir `https://challenges.cloudflare.com` a `script-src` y `frame-src`. Recomendado: restringir los dominios de la clave en el panel de Cloudflare. Residual anterior: `/verify` con el código de 6 dígitos del email no pide captcha (30 intentos/5 min por IP de Supabase, código de 30 min).
  - Privacidad: el servidor también envía a Cloudflare la IP del cliente (`remoteip`) al comprobar el registro. Para el aviso completo, comprobar la certificación de Cloudflare en el Swiss-U.S. DPF como base de la transferencia.
  - Ya no se bloquea: quien resuelva captchas (granjas humanas o servicios de resolución) sigue sujeto a los límites por cuenta, IP y subred y al hook.

## Gate 1: subida directa a Storage (2026-12-05)
- **Motivo:** Vercel Functions admite cuerpos de petición y respuestas (no en streaming) de 4,5 MB como máximo; la app acepta originales de hasta 20 MB.
- **Flujo:** el navegador calcula el SHA-256 y el tipo; `POST /api/documents/sign` (JSON, ≤ 16 KB, sesión, mismo origen, 10/min) firma con la sesión del usuario la ruta `<usuario>/<sha256>.<ext>` que construye el servidor (RLS del bucket: solo su carpeta, no suprimido) y rechaza duplicados antes de mover un byte; el navegador hace `PUT` directo a Storage (sin cookies ni claves); `POST /api/documents` (JSON) descarga el objeto y comprueba tamaño, tipo real = extensión, Content-Type guardado = tipo real y hash. Si algo no cuadra, el backend borra el objeto (415/400 `mismatch`); si no hay objeto, 400 `not_uploaded`. Un objeto huérfano de un intento anterior no se vuelve a subir: se verifica y se registra.
- **Ver el original:** `/api/documents/[id]/file` en streaming desde Storage con la sesión del usuario, sin URL firmada (no queda un enlace válido en el historial). Tipo según la extensión de la ruta, `nosniff` y CSP `sandbox`.
- **Análisis previo:** sigue recibiendo el archivo (no guarda nada antes de confirmar), con tope de 4 MB (decisión del propietario); por encima, aviso y relleno a mano.
- Revisión Opus (sin críticos ni altos) aplicada:
  - M1: el registro no descarga ni borra una ruta ya registrada (con la política de insert, un usuario podía subir por REST contenido falso bajo un nombre ya confirmado y hacer que el backend lo borrara con service_role).
  - M2: la confirmación solo respalda un archivo cuyo nombre es `<usuario>/<sha256>.<ext>`, con ese hash y ese tipo real, aunque se haya subido y registrado por REST saltándose el servidor.
  - B1 (**confirmado en local**): una URL firmada con upsert ANTES de existir el objeto permitía sobrescribir el original después de registrarlo o confirmarlo. Trigger `documents_objects_immutable` (migración `20261206000000_documents_immutable.sql`): ningún UPDATE en el bucket.
- **B2 (2026-12-05, migración `20261206010000_storage_hygiene.sql`):**
  - Solo nombres `<usuario>/<sha256>.<ext>` en el bucket, en la política de insert (la firma de una URL pasa por ella) y en un trigger (cualquier camino de inserción, también el `PUT` de una URL firmada). Sin subcarpetas.
  - Tope de 20 objetos sin registrar por usuario (también frente a URLs firmadas en lote, que no pasan por la app); un registro deja sitio. Inserciones concurrentes pueden superarlo por poco (aceptado). Quien agote el tope con subidas fallidas espera a la limpieza diaria.
  - Limpieza diaria (cron de Vercel, `vercel.json`, 03:00 UTC; en Hobby, en cualquier momento de esa hora): `/api/cron/storage-cleanup` con `Authorization: Bearer <CRON_SECRET>` borra los objetos sin fila de más de 24 h (más que las 2 h de la URL firmada). `CRON_SECRET` obligatorio fuera de `next dev`. Carrera aceptada: un huérfano antiguo que se registre justo mientras se borra queda como documento sin archivo (`self_declared`).
  - Lista cerrada de funciones SECURITY DEFINER ampliada a `documents_orphans` (solo service_role) y `reject_document_object_abuse` (trigger).
  - Revisión Opus de B2 aplicada: bloqueo por usuario en el tope (M1; 40 subidas concurrentes no lo superaron en local ni antes del bloqueo, se añade por defensa), protocolo S3 de Storage desactivado (M2; **desactivarlo también en el proyecto remoto**), consultas con el índice `(user_id, storage_path)` (B2) y el cron se detiene si un lote no borra nada (B3).
  - **Abierto (Alto, A1):** `authenticated` puede insertar filas en `documents` por REST con cualquier `storage_path`; un objeto "registrado" así no cuenta en el tope ni lo borra el cron, así que el abuso de almacenamiento sigue posible. Opciones pendientes de decisión del propietario: registro solo por el backend (service_role) o tope total de objetos por usuario.
  - Abiertos (medio/bajo): M3, finalizar un huérfano de más de 24 h mientras el cron lo borra deja el documento sin archivo y no se puede volver a subir; B1, 20 subidas abandonadas bloquean nuevas subidas hasta 24-48 h con error genérico; B4, sin alerta si el cron falla (retención de originales sin registrar sin límite; documentar el plazo en el aviso de privacidad); B5, `CRON_SECRET` exigido también en previews (Vercel no ejecuta crons ahí).
