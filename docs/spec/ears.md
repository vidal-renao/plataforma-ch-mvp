# Especificación de Requisitos EARS — MVP v1.0 (Basel-Stadt)

**Proyecto:** Plataforma de Orientación Administrativa CH
**Versión:** 1.0.0-draft
**Alcance:** Línea laboral, desempleo (ALV/RAV) y bajas médicas/accidente (KTG/UVG) en Basel-Stadt. *(Familienzulagen transfronterizos diferido a v1.1).*

---

## 1. Ingesta Documental y Trazabilidad (`DOC`)

### `EARS-DOC-001` — Metadatos y enlace al original
* **Requisito:** **WHEN** se incorpore un documento (PDF, imagen o correo), **THE SYSTEM SHALL** registrar procedencia, periodo cubierto, empleador, misión, contrato asociado, estado de verificación y mantener un enlace inmutable al archivo original en Storage privado.
* **Criterio QA / Test:** Verificar que al subir un PDF se crea el registro con todos los metadatos obligatorios y URL firmada temporal para visualizar el original.

### `EARS-DOC-002` — Extracción IA asistida con confianza y resaltado
* **Requisito:** **WHEN** la IA analice un documento, **THE SYSTEM SHALL** presentar los datos extraídos únicamente como propuesta editable junto con un índice de confianza por campo y coordenadas visuales (`bounding boxes`) sobre el documento original, exigiendo confirmación humana antes de consolidar en el libro mayor.
* **Criterio QA / Test:** Comprobar que un dato con estado `proposed` no suma en las métricas ALV hasta que el usuario ejecuta la acción explícita de confirmación.

### `EARS-DOC-003` — Separación estricta de niveles de certeza
* **Requisito:** **WHEN** se consulte orientación sobre RAV, ALV o prestaciones, **THE SYSTEM SHALL** separar visual y estructuralmente: (1) hecho verificado por documento, (2) interpretación orientativa, (3) requisito pendiente y (4) resolución administrativa oficial con referencia normativa y fecha de consulta.
* **Criterio QA / Test:** Validar en UI y esquema JSON de respuesta que los cuatro bloques existen como entidades separadas y nunca se mezclan en un mismo párrafo.

---

## 2. Filtros y Cronología Bitemporal (`FLT`)

### `EARS-FLT-001` — Filtros multidimensionales del historial laboral
* **Requisito:** **WHEN** se abra el historial laboral, **THE SYSTEM SHALL** permitir filtrar simultáneamente por empleador (*Personalverleih* / directo), empresa de destino (*Einsatzbetrieb*), rango de fechas, contrato marco o de misión, modalidad (temporal/indefinido), estado de verificación, cantón y tipo de permiso.
* **Criterio QA / Test:** Ejecutar combinaciones de 3+ filtros en Playwright y verificar que los totales recalculados coinciden exactamente con los registros visibles.

### `EARS-FLT-002` — Periodos intersectados y eje bitemporal sin duplicidad
* **Requisito:** **WHEN** se seleccione un periodo de consulta, **THE SYSTEM SHALL** mostrar únicamente los apuntes cuyos periodos de devengo intersecten el rango seleccionado, distinguiendo la fecha de liquidación/nómina de la fecha real del evento y sin duplicar conceptos liquidados en meses posteriores.
* **Criterio QA / Test:** Fixture de nómina de abril que liquida horas de marzo; al filtrar solo marzo, deben aparecer las horas de marzo identificando su fecha de pago en abril, sin sumarse dos veces en el trimestre.

### `EARS-FLT-003` — Trazabilidad de correcciones y reversiones
* **Requisito:** **WHEN** se detecte una corrección, ajuste retroactivo o reversión (`Nachzahlung` / `Storno`), **THE SYSTEM SHALL** registrar un nuevo asiento vinculado al original en el libro mayor inmutable (*Append-Only*), manteniendo ambas operaciones visibles y evitando sumas duplicadas.
* **Criterio QA / Test:** Ingresar una nómina original de 160h y una corrección posterior de -8h (`Storno`); el sistema debe mostrar ambos asientos y calcular un neto exacto de 152h.

---

## 3. Cálculo Determinista y Reglas Jurídicas (`LEG`)

### `EARS-LEG-001` — Separación de horas trabajadas y subsidios por incapacidad
* **Requisito:** **WHEN** un justificante registre `Normalstunden`, **THE SYSTEM SHALL** computar esas horas de forma estrictamente separada de `Krankentaggeld` (enfermedad) y `Unfall-Taggeld` (accidente UVG/SUVA), sin equiparar categorías ni convertir subsidios en horas trabajadas automáticamente.
* **Criterio QA / Test:** Fixture con 100h `Normalstunden` y 40h `Krankentaggeld`; el motor debe devolver dos métricas independientes y nunca 140h trabajadas.

### `EARS-LEG-002` — Bloqueo ante falta de prueba contractual o continuidad
* **Requisito:** **IF** falta el contrato de misión (`Einsatzvertrag`), el contrato marco o prueba de pérdida de trabajo indemnizable, **THE SYSTEM SHALL** marcar el cómputo ALV como `Pendiente de verificación` (`Desconocido`) y generar la lista de documentos faltantes (ej. `Arbeitgeberbescheinigung`), sin adjudicar derecho RAV.
* **Criterio QA / Test:** Simular historial con nóminas pero sin `Einsatzvertrag`; verificar que el estado global devuelve `PENDIENTE_VERIFICACION` y bloquea cualquier estimación afirmativa de prestación.

### `EARS-LEG-003` — Evaluación granular de permisos de residencia
* **Requisito:** **WHEN** se seleccione un permiso `L`, `B` o `C`, **THE SYSTEM SHALL** distinguir nacionalidad (UE/AELC vs. terceros países), fecha de vigencia, cantón de residencia y actividad laboral autorizada, sin inferir derechos administrativos únicamente por la letra del permiso.
* **Criterio QA / Test:** Comparar dos perfiles con permiso `B` (uno ciudadano UE y otro tercer país con restricción de empleador); el motor debe aplicar reglas diferenciadas y solicitar copia del reverso del permiso.

### `EARS-LEG-004` — Inhibición ante normativa sin versión vigente
* **Requisito:** **IF** la regla normativa aplicable en el motor no tiene una fuente oficial vigente identificada para la fecha del evento, **THE SYSTEM SHALL NOT** emitir conclusiones orientativas afirmativas sobre derechos u obligaciones.
* **Criterio QA / Test:** Consultar una fecha fuera del rango de vigencia de la regla cargada; verificar que el sistema devuelve estado indeterminado con aviso de falta de cobertura normativa.

### `EARS-LEG-005` — Trazabilidad completa de conclusiones orientativas
* **Requisito:** **WHEN** se genere cualquier conclusión o simulación orientativa, **THE SYSTEM SHALL** adjuntar obligatoriamente la fuente legal oficial (ej. AVIG/AVIV), fecha de vigencia, fecha de última consulta, supuestos aplicados y estado de evidencia documental.
* **Criterio QA / Test:** Validar esquema Zod de salida del motor de reglas exigiendo campos no vacíos para `source_url`, `effective_date`, `assumptions[]` y `evidence_status`.

---

## 4. Seguridad, Privacidad y Cumplimiento (`SEC`)

### `EARS-SEC-001` — Aviso legal bloqueante y aprobación expresa
* **Requisito:** **IF** el usuario solicita exportar o preparar un expediente PDF/Excel o carta de solicitud oficial, **THE SYSTEM SHALL** mostrar un aviso de exención de responsabilidad legal (*disclaimer*) y exigir confirmación expresa antes de generar el documento final.
* **Criterio QA / Test:** Test E2E comprobando que el botón de descarga permanece deshabilitado hasta marcar la casilla de aceptación del aviso legal.

### `EARS-SEC-002` — Aislamiento RLS, cifrado y soberanía de datos UE/nDSG
* **Requisito:** **WHEN** se almacenen documentos privados o datos sensibles (salud, accidentes, nóminas, permisos), **THE SYSTEM SHALL** aplicar aislamiento estricto por usuario mediante políticas RLS en PostgreSQL, cifrado en tránsito y reposo, registro de auditoría y alojamiento exclusivo en región europea (`eu-central-1` Frankfurt) conforme a nDSG y RGPD.
* **Criterio QA / Test:** Test automatizado de integración intentando leer registros y archivos Storage del `Usuario A` usando el token JWT del `Usuario B`, verificando rechazo `403/0 rows`.
