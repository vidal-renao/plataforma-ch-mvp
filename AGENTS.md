# AGENTS.md — Gobernanza y Reglas Transversales

**Proyecto:** Plataforma de Orientación Administrativa CH (MVP v1.0 - Basel-Stadt)
**Propietario:** VIDAL ECOSYSTEM
**Estado:** PROPUESTA APROBADA PARA ESPECIFICACIÓN (NO DESPLEGAR SIN GATE 1)

---

## 1. Guardrails Inquebrantables (Reglas de Oro)
1. **Cero declaraciones legales automáticas:** El sistema es una herramienta de orientación y estructuración documental. NUNCA debe declarar un derecho legal confirmado ni presentar estimaciones como resoluciones oficiales de RAV, ALK, SUVA u otras autoridades.
2. **Incertidumbre como primera clase:** El estado `Desconocido / Pendiente de verificación` es obligatorio siempre que falte evidencia documental (ej. `Einsatzvertrag` o `Arbeitgeberbescheinigung`) o normativa vigente.
3. **Separación estricta IA vs. Cálculo:** Los modelos LLM solo actúan en la fase de ingesta como propuesta de extracción (devolviendo nivel de confianza y coordenadas visuales). Todo cálculo de horas, bases y plazos se ejecuta exclusivamente mediante reglas deterministas versionadas y testeadas.
4. **Inmutabilidad Bitemporal (Append-Only Ledger):** Ningún apunte financiero o laboral se sobrescribe. Cada registro conserva fecha de devengo (periodo real) y fecha de liquidación (nómina). Las correcciones (`Storno`, `Nachzahlung`) generan asientos vinculados.
5. **Human-in-the-Loop obligatorio:** Ningún dato extraído se consolida sin validación del usuario, y ningún expediente se exporta o envía sin aprobación expresa tras visualizar el aviso legal (*disclaimer*).

---

## 2. Estándares Técnicos y Seguridad
* **Frontend:** Next.js 15 (App Router), TypeScript `strict: true`, Tailwind CSS, `next-intl` (DE / EN / ES).
* **Backend & Datos:** Supabase (Auth, PostgreSQL con Row Level Security activo en todas las tablas, Storage privado). Alojamiento estricto en región UE (`eu-central-1` Frankfurt) para cumplimiento nDSG / RGPD.
* **Validación:** Esquemas `Zod` estrictos en toda entrada de usuario, API y salida de extracción IA.
* **Calidad y Testing (TDD estricto):** Ninguna regla jurídica o filtro se implementa sin antes tener su test unitario en `Vitest` con fixtures anónimos y su prueba de aislamiento RLS.

---

## 3. Flujo de Trabajo Obligatorio (Harness)
1. **Especificación (`/docs/spec/ears.md`):** Fuente única de verdad de requisitos funcionales y de seguridad.
2. **Planificación (`/docs/plan/`):** Diseño técnico, ADRs y criterios de aceptación.
3. **Tareas (`/docs/tasks/`):** Desglose en fases de máximo 10 tareas atómicas.
4. **Tests antes de código:** `Vitest` (reglas deterministas), `Playwright` (E2E) y tests de seguridad RLS.
5. **Implementación y Revisión:** Trazabilidad directa por código `EARS-XXX-000` y actualización de `CHANGELOG.md`.

---

## 4. Roles del Sistema
* **`coordinator`:** Gestiona el avance entre Gates (Gate 0: Validación expediente RAV 2025-2026 -> Gate 1: Aprobación MVP), bloquea despliegues no autorizados y mantiene coherencia.
* **`planner`:** Traduce requisitos EARS en planes técnicos, modelos de datos y tareas atómicas.
* **`db-architect`:** Diseña el esquema PostgreSQL bitemporal, índices, políticas RLS y cifrado en Supabase (`eu-central-1`).
* **`frontend-designer`:** Construye componentes accesibles en Next.js 15, visor PDF con resaltado de coordenadas y filtros multidimensionales.
* **`implementer`:** Escribe las reglas deterministas en TypeScript, validaciones Zod y lógica de negocio tras aprobarse los tests.
* **`reviewer`:** Audita cumplimiento de Guardrails, cobertura de tests EARS, aislamiento RLS y ausencia de alucinaciones legales. *(Nota: Una autorrevisión nunca se reporta como revisión independiente).*
* **`docs-keeper`:** Mantiene actualizados `MEMORY.md`, `README.md`, `CHANGELOG.md` y las referencias normativas suizas.
