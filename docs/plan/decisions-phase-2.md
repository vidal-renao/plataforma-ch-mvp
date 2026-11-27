# Decisiones y desviaciones — Fase 2

## T2.1 Empleo temporal y directo
- La modalidad se decide por empleador. Cualquier indicio de misión (documento temporal aunque esté pendiente, o empresa de destino) cuenta como temporal.
- Empleo directo solo con un contrato que conste: `arbeitsvertrag` o `unbefristet`. Mixto exige ambos juegos; desconocido exige el juego temporal.
- Interpretación pendiente de revisión jurídica.

## T2.5 Subida
- La ruta es `<uid>/<sha256>.<ext>`: el nombre del cliente no se guarda.
- La subida deja el documento `pending`; pasa a `document_backed` en `/confirm`, tras la revisión del usuario, porque entonces se congelan los metadatos.

## Limitaciones conocidas
- Con dos empleadores de distinta modalidad, la conclusión ALV lista "trabajo temporal" y "empleo directo" sin decir a cuál corresponde cada una (también en el PDF).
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

**Método:** sobrescritura y borrado irreversibles (anonimización de campos), **no** crypto-shredding con claves por usuario. La tarea nombra "crypto-shredding": esta es una desviación que requiere aprobación.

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
- `pdf-lib` con fuentes estándar: solo WinAnsi; otros caracteres se transliteran o se sustituyen por "?" y se avisa en el documento.
- Incluye solo apuntes confirmados, sin prorrateo. El CSV se mantiene.
- La carta es un borrador en alemán, sin citar obligaciones legales, con huecos para los datos personales. Falta revisión lingüística y jurídica.

## Pendiente antes de Gate 1 (revisión final)
- Extracción externa: consentimiento por documento, aviso, límite de frecuencia, residencia de datos (incluidos modelos de respaldo).
- Auth: `supabase/config.toml` es de desarrollo (`sign_in_sign_ups = 600`, sin confirmación de correo). El servidor Next llama a Auth con una sola IP: falta limitación por cliente. El alta revela si un correo ya existe.
- Sin límite de frecuencia en subida ni extracción; cada subida ocupa hasta 20 MB en memoria.
- CSP parcial (`frame-ancestors`, `object-src`, `base-uri`): falta una política de scripts.
