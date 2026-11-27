# CLAUDE.md — Instrucciones Operativas para Claude Code

**Proyecto:** Plataforma de Orientación Administrativa CH (MVP v1.0 - Basel-Stadt)
**Fuente de Verdad:** Lee y obedece estrictamente `AGENTS.md` antes de cualquier acción. No dupliques reglas; ante cualquier conflicto prevalece `AGENTS.md`.

## 1. Documentación del Sistema (Lectura Obligatoria)
- `AGENTS.md`: Reglas transversales, guardrails legales y roles.
- `docs/spec/ears.md`: Requisitos funcionales y de seguridad codificados (`EARS-XXX-000`).
- `docs/plan/architecture.md`: Esquema SQL bitemporal, políticas RLS y fronteras de módulos.
- `docs/tasks/phase-1.md`: Secuencia de tareas atómicas ordenadas por dependencia.
- `MEMORY.md`: Índice de estado actual del proyecto.

## 2. Flujo de Trabajo Autónomo (TDD Estricto)
1. Toma la siguiente tarea pendiente de `docs/tasks/phase-1.md`.
2. Escribe primero el test unitario (`Vitest`) o E2E (`Playwright`) vinculado al código `EARS-XXX-000` usando `tests/fixtures/`.
3. Ejecuta el test y verifica que falla por ausencia de implementación.
4. Escribe el código mínimo necesario en TypeScript strict (`strict: true`).
5. Ejecuta la batería de verificación antes de marcar la tarea como completada.
6. Actualiza `MEMORY.md` al finalizar cada bloque de tareas.

## 3. Comandos Permitidos
- `npm run test` (Vitest unitario y reglas deterministas)
- `npm run test:e2e` (Playwright)
- `npm run typecheck` (`tsc --noEmit`)
- `npm run lint` (ESLint)
- `npx supabase db reset` / `npx supabase test db` (Validación de migraciones y RLS en local)

## 4. Bloqueos de Seguridad (PROHIBIDO)
- **PROHIBIDO** desplegar a Vercel producción o conectar credenciales productivas sin aprobación explícita en `MEMORY.md` (Gate 1).
- **PROHIBIDO** usar llamadas a LLMs dentro de `src/domain/rules/` (el motor jurídico debe ser 100% determinista y puro).
- **PROHIBIDO** emitir mensajes que declaren derechos legales confirmados (`RAV`, `ALV`, `KTG`, `UVG`).
