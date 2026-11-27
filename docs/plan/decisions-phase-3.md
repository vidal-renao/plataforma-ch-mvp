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
