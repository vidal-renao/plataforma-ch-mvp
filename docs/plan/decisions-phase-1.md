# Decisiones y desviaciones — Fase 1

## Desviaciones respecto a `architecture.md`
- `documents` añade `source_type` (procedencia), `mission_reference`, `contract_document_id` (EARS-DOC-001) y `content_sha256`.
- `permit_profiles` añade `employer_restriction`. Se añade la tabla `audit_log` (EARS-SEC-002).
- Los `id` son `uuid` en base de datos; Zod admite texto para los fixtures.
- `documents` no tiene `DELETE` para usuarios y su política RLS es por comando, no un único `FOR ALL`.
- Un apunte nace `proposed` (cualquier rol). Las correcciones enlazan solo al original, dentro de su devengo, y no pueden dejar el neto negativo.
- Un documento nace `pending`; fuera de `pending` o con apuntes confirmados, sus metadatos quedan congelados.

## Verificación en 3 niveles
| Estado | Quién lo asigna | Condición | ALV |
|---|---|---|---|
| `self_declared` | dueño o backend | sin archivo en Storage | pendiente |
| `document_backed` | solo backend (`service_role`) | archivo con firma PDF/PNG/JPEG/correo y SHA-256 único por usuario | orientación condicionada |
| `officially_verified` | `reviewer` o `service_role` | solo desde `document_backed` | orientación |

- `back_side_verified` y `work_authorized`: solo `reviewer` o `service_role`; si el usuario cambia el permiso, se anulan.
- `reviewer` es un rol de PostgreSQL; no se usan claims de `user_metadata`.
- Los apuntes solo se confirman sobre un documento ya confirmado y no rechazado.
- Solo `officially_verified` aparece como hecho verificado (EARS-DOC-003).
- Los guards confían en `current_user`: no añadir funciones `SECURITY DEFINER` que escriban en estas tablas (hay un test).

## Supuestos del motor (pendientes de revisión jurídica)
- La ventana normativa 2026-01-01 a 2026-12-31 es la cobertura del MVP, **no** una vigencia certificada.
- `source_url` apunta al ELI oficial de Fedlex (2026-11-27). Se comprobó la correspondencia ELI–número SR, no el contenido del texto. `legal_review_pending: false` en las tres reglas es una decisión del propietario sobre las fuentes; la interpretación y la cobertura 2026 siguen pendientes de revisión jurídica y así se avisa en cada conclusión.
- La puerta ALV exigía el juego temporal también en empleo directo. Sustituido en la Fase 2 (T2.1): ver `decisions-phase-2.md`.
- Cada contrato debe cubrir por sí solo el devengo de cada apunte (no se unen tramos).

## Limitaciones conocidas
- La UI usa datos de demostración en memoria: no hay Auth, subida de archivos ni lectura desde Supabase.
- El filtro por tipo de permiso es todo o nada (no hay historial de permisos).
- Un apunte que cruza dos periodos cuenta entero en ambos (sin prorrateo): no sumar totales de periodos contiguos.
- El motor no valida el formato de las fechas de consulta; los datos persistidos sí pasan por Zod.
- El borrador de expediente es CSV (Excel). No hay PDF ni carta.
- La auditoría registra escrituras, no lecturas (tampoco las del `reviewer`).
- El duplicado se detecta por bytes idénticos: un PDF reexportado o alterado en un byte no se detecta, y quien declara sin archivo puede registrar los mismos datos dos veces.
- "Respaldado" significa que hay un archivo adjunto con firma admitida. Nadie comprueba que su contenido coincida con los datos declarados.
- La base de datos confía en el hash que envía el backend.
- `confirmDocument` (`src/services/verification/`) no está conectado a ninguna ruta ni pantalla: la app aún no tiene Auth ni subida de archivos.
- No hay forma de iniciar sesión como `reviewer`: el backend tendría que firmar un JWT con ese rol.
- Si un documento pasa a `rejected`, sus apuntes ya confirmados siguen sumando horas.
- Los permisos creados por usuarios quedan siempre pendientes hasta que actúe un revisor.
- Una conclusión `INDETERMINADO` sigue citando la versión normativa de respaldo.
- Los ids de Zod no se validan como UUID.
- EARS-DOC-002 (adaptador de IA, confianza y bounding boxes) no tiene tarea en la Fase 1.

## Decisiones del propietario tomadas
### Alcance del rol `reviewer` (2026-11-27, a implementar en Fase 2)
- El `reviewer` se asigna **por caso y con consentimiento expreso del usuario**.
- **Nunca** tendrá acceso global a expedientes médicos.
- **Estado actual (incumple esta decisión):** las políticas de `20261127020000_verification_tiers.sql` permiten a `reviewer` leer documentos y perfiles de permiso de todos los usuarios, incluidos certificados médicos. No emitir ningún JWT `reviewer` ni desplegar hasta sustituirlas por la asignación por caso con auditoría de accesos.

## Decisiones del propietario pendientes
1. **Acceso a archivos del `reviewer`.** Hoy no puede abrir los archivos de Storage; se decidirá junto con la asignación por caso.
2. **Supresión nDSG/RGPD frente a append-only.** (Resuelto en la Fase 2: ver `decisions-phase-2.md`.) Los apuntes confirmados, la auditoría (que contiene copias de datos) y los originales no pueden borrarse. Falta un procedimiento de supresión.
3. **Región `eu-central-1`.** No verificable en local; comprobar al crear el proyecto remoto.
4. **Cifrado en reposo.** Depende del proveedor; no hay cifrado a nivel de columna.
