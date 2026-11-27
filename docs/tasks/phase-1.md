# Fase 1 — Tareas Atómicas TDD (Núcleo Bitemporal y Motor Jurídico)

Ejecutar estrictamente en orden. Cada tarea requiere test fallido previo -> implementación mínima -> test en verde.

1. **[T1 - Setup & Zod]** Inicializar esquemas Zod de dominio (`DocumentSchema`, `LedgerEntrySchema`, `PermitProfileSchema`, `RuleConclusionSchema`) validando `EARS-DOC-001` y `EARS-LEG-005`.
2. **[T2 - DB & RLS]** Crear migraciones SQL en `supabase/migrations/` para tablas bitemporales y políticas RLS; validar aislamiento entre Usuario A y Usuario B (`EARS-SEC-002`).
3. **[T3 - Bitemporal Filter]** Implementar filtro de intersección de periodos (`accrual_start..accrual_end`) distinguido de `settlement_date` sin duplicar meses posteriores (`EARS-FLT-002`).
4. **[T4 - Storno/Nachzahlung]** Implementar cálculo neto de asientos vinculados en el libro mayor inmutable usando `tests/fixtures/rav-temporal-basel.json` (`EARS-FLT-003`).
5. **[T5 - Concept Separation]** Implementar motor de agregación que separa `Normalstunden` de `Krankentaggeld` y `Unfall-Taggeld` (`EARS-LEG-001`).
6. **[T6 - Contract Gate]** Implementar regla de bloqueo: si falta `Einsatzvertrag`, devolver `PENDIENTE_VERIFICACION` y listar documentos requeridos (`EARS-LEG-002`).
7. **[T7 - Permit Evaluator]** Implementar evaluación granular de permisos `L/B/C` diferenciando `EU_EFTA` vs `THIRD_COUNTRY` (`EARS-LEG-003`).
8. **[T8 - Normative Guard]** Implementar inhibición automática cuando la fecha de consulta no tiene regla oficial vigente (`EARS-LEG-004`).
9. **[T9 - UI & Multidimensional Filters]** Construir vista de historial laboral en Next.js 15 con filtros combinados y separación visual de 4 capas informativas (`EARS-FLT-001`, `EARS-DOC-003`).
10. **[T10 - Export Disclaimer]** Implementar generación de borrador de expediente con checkbox de exención legal bloqueante y test E2E en Playwright (`EARS-SEC-001`).
