# Decisiones y desviaciones — Fase 2

## T2.1 Empleo temporal y directo
- La modalidad se decide por empleador. Cualquier indicio de misión (documento temporal aunque esté pendiente, o empresa de destino) cuenta como temporal.
- Empleo directo solo con un contrato que conste: `arbeitsvertrag` o `unbefristet`. Mixto exige ambos juegos; desconocido exige el juego temporal.
- Interpretación pendiente de revisión jurídica.

## T2.5 Subida
- La ruta es `<uid>/<sha256>.<ext>`: el nombre del cliente no se guarda.
- La subida deja el documento `pending`; pasa a `document_backed` en `/confirm`, tras la revisión del usuario, porque entonces se congelan los metadatos.

## Limitaciones conocidas
- El original se sirve por una ruta con sesión, no por URL firmada temporal (criterio QA de EARS-DOC-001).
- La supresión depende de un trigger en `storage.objects`: comprobar que puede crearse en un proyecto alojado.
- La referencia de misión se recoge al subir; la pantalla de revisión no la edita.

## T2.2 Reviewer por caso
- Una concesión (`case_review_grants`) cubre un documento o un permiso, máximo 30 días, revocable una sola vez.
- El reviewer solo tiene `SELECT (id, user_id)`. El contenido se lee con `review_document` / `review_permit`, que auditan antes de devolver. Postgres no puede auditar un `SELECT`.
- Las funciones `SECURITY DEFINER` son una lista cerrada comprobada por pgTAP. Solo `erase_user_data` escribe en tablas protegidas.
- La auditoría de lectura depende de que la transacción se confirme (PostgREST confirma por defecto; no habilitar `tx=rollback`).
- Los archivos de Storage siguen denegados al reviewer (decisión del propietario aún abierta).
- No hay pantalla para conceder o revocar: solo API.

## T2.3 Supresión (ADR)
Orden: (1) `erase_user_data` (una transacción; bloquea nuevas escrituras), (2) purga de la carpeta del usuario por la API de Storage, (3) borrado lógico en Auth, (4) vaciado de email e IP en `auth.audit_log_entries` y segunda purga. Cada paso es repetible.

**Método:** sobrescritura y borrado irreversibles (anonimización de campos), sin crypto-shredding por ahora (aprobado por el propietario, ver abajo).

**Se elimina:** nombres de empleador y empresa, misión, ruta y hash del archivo, tipo de documento, perfiles de permiso, apuntes propuestos, notas y copias de datos en `audit_log`, archivos, email de Auth.

**Permanece (seudónimo bajo el UUID):** periodos y cantón de los documentos; apuntes confirmados con concepto (incluido enfermedad/accidente), horas e importes; eventos de auditoría sin datos. Requiere revisión jurídica para decidir si basta bajo nDSG/RGPD.

**No cubierto:** copias de seguridad, WAL, registros del proveedor (Auth, Storage, Postgres) y subidas multiparte a medias.

### Riesgos aceptados tras la auditoría Opus
- El reviewer puede deducir `verification_status` por el error de una transición inválida, sin fila de lectura.
- La excepción depende de `current_user = 'postgres'` más una marca: una futura función definer, un job o una sesión SQL de operador la heredarían. Endurecer con un rol propietario dedicado antes de Gate 1.
- Los JWT `reviewer` de un usuario suprimido no deben emitirse (hoy nadie los emite).

La excepción a la inmutabilidad exige a la vez `current_user = 'postgres'` (contexto definer) y la marca local `app.erasure` del usuario.

## T2.6 Extracción
- Proveedor predeterminado: simulado (no lee el documento).
- Proveedor LLM: Claude (SDK oficial, `claude-opus-5-5` por defecto, salida estructurada y `fallbacks: "default"`). Nunca se ha llamado a la API real.
- Activarlo envía documentos fuera de la UE: bloqueado por una constante en el código (`GATE1_EXTERNAL_EXTRACTION`). Los certificados médicos nunca se envían.
- Las coordenadas que devuelve un LLM son aproximadas.

## T2.8 Prorrateo y validación
- Opcional y desactivado por defecto; por días naturales. No es una regla jurídica y así se avisa. El expediente exportado nunca prorratea.
- Fechas y UUID se validan en la frontera de consulta (`src/domain/query.ts`), no en los esquemas de registro: el fixture canónico usa ids de texto.

## T2.9 Expediente PDF
- `pdf-lib`; las fuentes estándar iniciales se han sustituido: DejaVu Sans embebida (ver abajo).
- Incluye solo apuntes confirmados, sin prorrateo. El CSV se mantiene.
- La carta es un borrador en alemán, sin citar obligaciones legales, con huecos para los datos personales. Falta revisión lingüística y jurídica.

## Pendiente antes de Gate 1 (revisión final)
- Extracción externa: consentimiento por documento, aviso, límite de frecuencia, residencia de datos (incluidos modelos de respaldo).
- Auth: `supabase/config.toml` es de desarrollo (`sign_in_sign_ups = 600`, sin confirmación de correo). El servidor Next llama a Auth con una sola IP: falta limitación por cliente. El alta revela si un correo ya existe.
- Sin límite de frecuencia en subida ni extracción; cada subida ocupa hasta 20 MB en memoria.
- CSP parcial (`frame-ancestors`, `object-src`, `base-uri`): falta una política de scripts.

## Decisiones del propietario (2026-11-27)
1. **Supresión:** aprobada la anonimización y borrado irreversibles, sin crypto-shredding por ahora. **Antes de Gate 1: validar jurídicamente los apuntes residuales bajo UUID** (incluidos enfermedad y accidente).
2. **Original (EARS-DOC-001):** aprobado servirlo por ruta protegida que comprueba la sesión activa.
3. **Extractor:** la salida fuera de la UE sigue bloqueada; proveedor europeo con consentimiento explícito.

## Extractor europeo (`bedrock-eu`)
- Amazon Bedrock con endpoint fijado en el código a `eu-central-1`; la variable `ANTHROPIC_BEDROCK_MANTLE_BASE_URL` no puede desviarlo. Solo ids `anthropic.*` (sin perfiles `us.`/`global.`/`apac.`).
- Sin modelos de respaldo (Bedrock no los admite). Certificados médicos: nunca se envían.
- Consentimiento por documento y envío: se comprueba en el servidor y se guarda en `extraction_consents` antes de enviar.
- **No verificado:** nunca se ha llamado a Bedrock. La cuenta AWS debe confirmar que el modelo está disponible en `eu-central-1` y que la inferencia no sale de la región.
- Credenciales AWS reales = credenciales productivas: requieren Gate 1 (CLAUDE.md §4).
- El tipo de documento lo declara el usuario: un certificado médico mal clasificado se enviaría si el usuario consiente.

## PDF
- DejaVu Sans y Bold embebidas con subconjunto (paquete `dejavu-fonts-ttf`, con su licencia). Cubre latín extendido, griego y cirílico; no chino, japonés ni emoji (salen "?" con aviso). Sin composición de derecha a izquierda.

## Revisión focalizada (Opus, 2026-11-27)
Dos hallazgos altos:
- **H1 (corregido):** `ANTHROPIC_LOG=debug` escribía el documento en los registros. El cliente fija registro y trazas apagados, redirecciones como error, y no se construye si hay `ANTHROPIC_CUSTOM_HEADERS`.
- **H2 (bloqueado, decisión abierta):** según la documentación, `eu-central-1` solo ofrece enrutado Global y EU, no "solo región". `bedrock-eu` no envía nada (`EU_ROUTING_CONFIRMED = false`) y no registra consentimiento. **El propietario debe elegir antes de Gate 1:** Fráncfort con perfil EU y enrutado confirmado por AWS, o una región UE "solo región" (p. ej. `eu-west-1`, `eu-north-1`) con texto y versión de consentimiento nuevos.

Limitaciones anotadas:
- Los consentimientos sobreviven a la supresión como prueba (art. 7.1 RGPD): solo contienen identificadores. Pendiente de validación jurídica.
- Un usuario puede insertar filas de consentimiento por la API sin que haya envío.
- El bloqueo médico depende del tipo que declara el usuario.
- La región de ejecución de la función no está fijada; fijarla al desplegar.
- Empleadores se agrupan por nombre exacto (mayúsculas o normalización Unicode distintas cuentan aparte).
- Un apunte sin documento identificable no aparece en el desglose, aunque influye en las pruebas exigidas.

## Irlanda (decisión del propietario, 2026-11-27) — resuelve H2
- `bedrock-eu` usa solo `eu-west-1` en bedrock-mantle, región única. Sustituye a Fráncfort en todo lo anterior.
- **Cambio de modelo:** la ficha de AWS de Claude Opus 5.5 no marca "In-Region" en mantle para `eu-west-1`. Predeterminado: `anthropic.claude-opus-5`. Lista cerrada de modelos en el código; cualquier otro falla antes de enviar.
- Fuentes: https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-opus-5.html y .../model-card-anthropic-claude-opus-5-5.html. La página de platform.claude.com marca `eu-west-1` como "In-region only" sin desglosar por modelo; prevalece la ficha de AWS.
- Las fichas no dicen si mantle admite PDF como entrada. La cuenta AWS debe habilitar el modelo.
- **No verificado:** nunca se ha llamado a Bedrock; la región única se apoya en documentación, no en una cuenta.
- **Modelo (decisión del propietario, 2026-11-27):** predeterminado `anthropic.claude-sonnet-5-5`, que sustituye a Opus 5. Ficha: https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-sonnet-5-5.html
- El bloqueo por código se ha retirado: con credenciales AWS, `bedrock-eu` y consentimiento, el documento se envía. No configurar credenciales antes de Gate 1.
- AGENTS.md fija el alojamiento de datos en `eu-central-1`; este es procesamiento en `eu-west-1`, aceptado por el propietario.
