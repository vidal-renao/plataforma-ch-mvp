# MEMORY.md — Estado del Proyecto

- **Proyecto:** Plataforma de Orientación Administrativa CH (MVP v1.0 - Basel-Stadt)
- **Propietario:** VIDAL ECOSYSTEM
- **Estado Global:** Fase 1 (T1–T10) implementada y verificada en local (2026-11-27). Fusionado en `main` y subido a GitHub (repo privado), sin despliegue, sin proyecto Supabase remoto. Fase 2 (T2.1–T2.10) implementada, verificada en local y fusionada en `main` (2026-11-27), sin despliegue. Fase 3 (T3.1–T3.6) implementada y verificada en local en `main` (2026-11-27), respaldada en GitHub, sin despliegue (despliegue bloqueado hasta Gate 1).
- **Region Cloud Objetivo:** UE Frankfurt (`eu-central-1`) - Cumplimiento nDSG / RGPD

## Gates de Aprobación
- [ ] **Gate 0:** Validación de expediente personal RAV 2025-2026 y lagunas documentales.
- [ ] **Gate 1:** Aprobación expresa de alcance MVP v1.0, UI y matriz EARS antes de despliegue.

## Progreso Fase 1 (`docs/tasks/phase-1.md`)
- [x] Setup (Next.js 15, TS strict, Tailwind, next-intl DE/EN/ES, Vitest, Playwright, Zod)
- [x] Bloque A: T1 Zod, T2 migraciones y RLS
- [x] Bloque B: T3–T5 libro mayor y separación de conceptos
- [x] Bloque C: T6–T8 puertas ALV, permisos y cobertura normativa
- [x] Bloque D: T9–T10 historial, cuatro capas y exportación con aviso
- [x] Auditoría por subagente Opus y correcciones. El agente no revisó `filters.ts`, `guidance.ts`, `dossier.ts` ni la UI, ni reauditó las correcciones.

- [x] Verificación en 3 niveles: cierra el hallazgo alto de autoverificación. Segunda revisión Opus aplicada (sus correcciones no se han reauditado).

## Última verificación
Fase 3: 274 unitarios, 196 pgTAP, 20 de API/RLS local, 31 E2E (26 principales, 2 proveedor europeo, 3 parser local), typecheck y lint sin errores (`docs/evidence/phase3-final-verification.txt`). El cierre intermitente de `tests/rls/erasure.test.ts` (código 3221226505, Windows) no se repitió en esta ejecución; causa sin investigar.

## Fase 2 (decidido por el propietario)
- `reviewer` por caso y con consentimiento expreso; nunca acceso global a expedientes médicos. Implementado en T2.2 (solo local); sigue sin emitirse ningún JWT `reviewer`.

## Antes de Gate 1
- [x] Revisión de enlaces ELI (2026-11-27): AVIG, AVIV, AIG y UVG en `registry.ts`; `alv.evidence` y `permit.third_country` con `legal_review_pending: false` por instrucción del propietario.
- [x] FZA (SR 0.142.112.681) confirmado por el propietario: `permit.eu_efta` con `legal_review_pending: false`.
- [ ] Revisión jurídica de la interpretación de las reglas y de la ventana de cobertura 2026: la comprobación de enlaces no la cubre.
- [ ] Validación jurídica de los apuntes residuales bajo UUID tras la supresión.
- [x] Bedrock UE: Irlanda `eu-west-1` en región única (decisión del propietario), modelo `anthropic.claude-sonnet-5-5`.
- [ ] Antes de configurar credenciales AWS: verificar en la cuenta el modelo, la región única y la entrada PDF.
- Decisiones del propietario y limitaciones: `docs/plan/decisions-phase-1.md`.
- [x] `npm run verify` incluye `test:rls` (requiere `npx supabase start`).

## Progreso Fase 2 (docs/tasks/phase-2.md)
- [x] Bloque A (T2.1–T2.3), rama `feat/phase-2`: empleo temporal/directo, reviewer por caso, supresión nDSG/RGPD. Auditoría Opus de T2.2/T2.3 aplicada y reauditada en la revisión final. T2.1 solo autoverificada.
- [x] Bloque B (T2.4–T2.7): Auth y rutas protegidas, subida con SHA-256, extractor (simulado por defecto; Claude bloqueado hasta Gate 1, nunca llamado) y revisión en pantalla dividida.
- [x] Bloque C (T2.8–T2.10): prorrateo opcional y validación de consultas, expediente PDF y carta, flujo E2E y revisión final Opus (sin hallazgos altos; sus correcciones no se han reauditado).
- Decisiones: `docs/plan/decisions-phase-2.md` (supresión por anonimización aprobada por el propietario; pendientes antes de Gate 1).

## Progreso Fase 3 (docs/tasks/phase-3.md)
- [x] T3.1–T3.6 implementadas con TDD en `main` (2026-11-27), solo local, sin despliegue.
- [x] Auditoría por subagente Opus de ledger, RLS y parser: un hallazgo alto y uno medio corregidos (**no reauditados**); el consumo por PDF comprimido queda mitigado, no resuelto.
- Decisiones y límites: `docs/plan/decisions-phase-3.md`. Verificación: `docs/evidence/phase3-final-verification.txt`.

## Antes de Gate 1 (añadido en Fase 3)
- [ ] Probar el parser local con documentos reales anonimizados.
- [ ] (1) Aislar el parser PDF en un `worker_thread` con límites de tiempo y memoria, y aplicar rate limiting.
- [ ] (2) Decidir si el vínculo manual de contrato debe contar como prueba ALV, tras validar con los documentos reales del Gate 0 (hoy no cuenta).

## Gate 0 y Mejoras Fase 3.1 (docs/tasks/phase-3-gate0-fixes.md)
- [x] Gate 0 ejecutado en local con contratos, nóminas y Kündigung reales (Carejob AG y Servo Personal & Treuhand GmbH).
- [ ] T3.7 a T3.10 pendientes de ejecución (mejoras reales detectadas en Gate 0: contratos indefinidos, Kündigung, parser GAV/Carejob/Servo, confirmación masiva y rediseño editorial del PDF).

## Gate 0 y Mejoras Fase 3.1 (docs/tasks/phase-3-gate0-fixes.md)
- [x] Gate 0 ejecutado en local con contratos, nóminas y Kündigung reales (Carejob AG y Servo Personal & Treuhand GmbH).
- [ ] T3.7 a T3.10 pendientes de ejecución (mejoras reales detectadas en Gate 0: contratos indefinidos, Kündigung, parser GAV/Carejob/Servo, confirmación masiva y rediseño editorial del PDF).
