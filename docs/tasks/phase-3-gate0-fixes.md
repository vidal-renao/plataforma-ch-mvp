# Fase 3.1 — Mejoras Reales del Gate 0 (Parser GAV/Carejob/Servo, Contratos Indefinidos, Kündigung y Diseño PDF)

Ejecutar estrictamente en orden TDD (test fallido -> implementación mínima -> `npm run verify` en verde). Mantener coste 0 (sin llamadas a APIs externas).

1. **[T3.7 - Indefinite Contracts (`Unbefristet`) & `Kündigung` Document Type]**
   - Añadir opción/casilla `Contrato indefinido (unbefristet)` en contratos (`Einsatzvertrag`, `Arbeitsvertrag`, `Rahmenvertrag`) haciendo `Periodo hasta` opcional (`nullable` en BD/validación) y cubriendo nóminas posteriores a `Periodo desde`.
   - Añadir nuevo tipo de documento `termination_notice` (`Carta de despido / Fin de misión (Kündigung)`) en esquemas, migración SQL, UI (`DE/EN/ES`) y motor jurídico (`contract-gate.ts`) para cerrar formalmente la fecha efectiva de un contrato indefinido vinculado.

2. **[T3.8 - Real Swiss Payslip Parser (`Carejob` & `Servo Personal / GAV Personalverleih`)]**
   - Ampliar `local-parser` (`src/services/extraction/`) para soportar layouts con columnas `Basis | Ansatz | Betrag | Summe` (`Basislohn GAV Personalverleih`, `Total Stunden`), clasificar correctamente `13. Monatslohn` (separado de salario base), `Feiertagsentschädigung`, `Ferienentschädigung` (distinguiendo importes retenidos entre paréntesis `(249.50)` de pagos efectivos `Auszahlung Ferienguthaben`), y distinguir dietas exentas (`Verpflegungsspesen`) de suplementos cotizables (`Baustellenzulage`).
   - Extraer empleador y dirección también desde pies de página (`Servo Personal & Treuhand GmbH`, `Langenhagstrasse 1, CH-4147 Aesch BL`), fecha de emisión (`Aesch BL, 07.01.2025`), y mostrar aviso explícito cuando el PDF sea escaneado sin capa de texto.
   - Heredar automáticamente `Empresa de destino` y `Referencia de misión` del contrato confirmado del mismo empleador (y autocompletar esos campos en el formulario de subida si el usuario selecciona un `Contrato relacionado`).

3. **[T3.9 - Bulk Confirm Valid Lines & Cross-Contract UI Polish]**
   - Añadir botón `"Guardar y confirmar todas las líneas válidas"` en el visor dividido de documentos para consolidar de una vez nóminas con múltiples semanas (`Carejob`).
   - Corregir el cruce contractual en `contract-gate.ts` y en el PDF para que al existir un `Einsatzvertrag` confirmado para el empleador no siga listando `Einsatzvertrag` como pendiente ni marque falsamente modalidad mixta.
   - En la sección `Contratos cruzados` de la ficha del documento, ocultar el desplegable manual redundante si el contrato ya está cruzado automáticamente.

4. **[T3.10 - Applicant Profile & Editorial Swiss PDF Redesign]**
   - Ampliar la sección de Perfil/Permiso para guardar datos opcionales del solicitante (Nombre completo, Dirección, Código Postal y Ciudad) y almacenar la dirección del empleador extraída de los documentos.
   - Rediseñar el generador de PDF (`src/services/export/pdf.ts`) con estética institucional suiza (cabecera estructurada, bloques con fondo y bordes limpios, tabla alineada de apuntes y totales por empleador, pie de página `Seite X von Y`, prevención de líneas huérfanas entre páginas, y rellenado automático de remitente, destinatario con dirección y fecha actual en las cartas de solicitud).
   - Ejecutar `npm run verify` y actualizar `MEMORY.md` (marcando **Gate 0 completado**) y `CHANGELOG.md`.
