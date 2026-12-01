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
- Permisos del hijo: lectura solo de `pdf-child.mjs`, `pdf-watchdog.mjs`, la tarea y `node_modules/pdfjs-dist/legacy/build`; sin escritura, sin procesos hijos. Probado: no puede leer `package.json`, `.env.local` ni otros archivos del proyecto. **La red no se bloquea** (Node no la restringe): no es un sandbox completo.
- `--allow-worker` existe solo para el vigilante (pdf.js en Node ejecuta su "worker" falso en el mismo hilo). Efecto: el código que procesa el PDF también podría crear workers, que no ganan permisos de disco.
- Sondeo del RSS de otro PID descartado: en Windows exige lanzar `tasklist` (170-460 ms) o PowerShell (~2,4 s). El vigilante vive en el hijo (hilo propio, cada 50 ms); no lo detiene un bucle síncrono del hilo principal.
- En Windows, `process.kill(pid, "SIGKILL")` sobre uno mismo llega al padre como código 1 sin señal, igual que una excepción. Por eso el vigilante escribe una marca (`M` memoria, `T` plazo) en la tubería 3 antes de matarse. Sin marca y sin respuesta: aborto por montón agotado (código 134 o "heap out of memory" en stderr) = `memory`; cualquier otra salida = `failed`. El arranque envía los fallos no capturados por IPC y sale con código 2.
- Contrato: 413 `parse_memory` para exceso de RSS, montón agotado o aborto; 503 solo por tiempo (el padre a 10 s, el vigilante a 12 s si el padre desaparece). Se eliminan `overloaded` y `parser_unavailable`.
- Límites: montón 128 MB, crecimiento de RSS 384 MB sobre el arranque del hijo. Con 2 lecturas simultáneas como máximo (turnos existentes) el peor caso son ~2 x (128 + 384) MB.
- Turnos (2 globales, 1 por usuario, sin cambios): sin turno a tiempo responde 503 con `Retry-After: 5` (`busy`); el 429 queda solo para la frecuencia. La subida, que ya guardó el documento, espera hasta 20 s por turno; el análisis manual, 5 s.
- Validado con los 51 PDF del Gate 0 (solo lectura): 41 con texto y 10 escaneados, sin cortes por tiempo ni memoria; mediana 595 ms, máximo 1,2 s por lectura (el arranque del proceso cuesta unos 0,4 s más que el worker). Un PDF de 19,9 MB: 0,6 s.
- Sin reauditar: este cambio no ha pasado por auditoría independiente.
