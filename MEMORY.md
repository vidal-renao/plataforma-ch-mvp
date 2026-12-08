# MEMORY.md — Estado del Proyecto

- **Proyecto:** Plataforma de Orientación Administrativa CH (MVP v1.0 - Basel-Stadt)
- **Propietario:** VIDAL ECOSYSTEM
- **Estado Global:** Fase 1 (T1–T10) implementada y verificada en local (2026-11-27). Fusionado en `main` y subido a GitHub (repo privado), sin despliegue, sin proyecto Supabase remoto. Fase 2 (T2.1–T2.10) implementada, verificada en local y fusionada en `main` (2026-11-27), sin despliegue. Fase 3 (T3.1–T3.6) implementada y verificada en local en `main` (2026-11-27), respaldada en GitHub, sin despliegue (despliegue bloqueado hasta Gate 1). Fase 3.1 (T3.7–T3.10) en `main` en local (2026-11-28), sin subir.
- **Region Cloud Objetivo:** UE Frankfurt (`eu-central-1`) - Cumplimiento nDSG / RGPD

## Gates de Aprobación
- [x] **Gate 0:** Validación de expediente personal RAV 2025-2026 y lagunas documentales (completado 2026-11-28).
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
- [x] Probar el parser local con documentos reales (Gate 0, 2026-11-28).
- [x] (1) Parser PDF aislado en `worker_thread` con límites y rate limiting (2026-11-29). Auditoría independiente (subagente Opus, 2026-11-29): sin críticos; 2 altos y 4 medios. `npm run verify` salida 0: 352 unitarios, 222 pgTAP, 20 API/RLS, 35 E2E (27 + 2 + 6).
- [x] Bloqueador 1 (2026-12-01): subproceso efímero por lectura (`pdf-child.mjs`) con `--permission`, entorno vacío, vigilante de RSS en el hijo y 413 por memoria. **Requiere Node >= 24.** Auditoría Opus hecha (C1 cwd, A1 sqlite, M1-M4 corregidos con test; correcciones **no reauditadas**). Riesgos residuales aceptados: señales entre procesos del mismo usuario y red del hijo (mitigar en contenedor/red de destino). `npm run verify` salida 0 tras las correcciones: 378 unitarios, 222 pgTAP, 20 API/RLS, 35 E2E (`docs/evidence/gate1-audit-final-verification.txt`).
- [x] Bloqueador 2 (2026-12-04): presupuesto de tiempo de lector por usuario/IP/subred en Postgres (`abuse_charges`) con reserva atómica y ajuste; alta pública de Supabase cerrada, cuentas creadas por el servidor tras el límite de altas por IP. Producción exige `TRUSTED_IP_HEADER=x-vercel-forwarded-for` y `ABUSE_KEY_SECRET` (no arranca sin ellos); desactivar también el alta en el proyecto Supabase remoto. Revisión Opus hecha y hallazgos A1-A2, M1-M2, M4, B1-B7 corregidos con test. Re-auditoría Opus: N1-N3 corregidos (exigencia también en previews y `next start`, arranque comprueba el alta cerrada, sin IP válida no hay alta); N4-N9 bajos documentados o pendientes. Inicio de sesión con límite propio de intentos fallidos por cuenta/IP/subred (2026-12-04). Camino directo `/auth/v1/token` cerrado con el hook "Password Verification Attempt" (50 fallos/15 min por cuenta). El propietario confirma (2026-12-04) que su plan de Supabase incluye el hook. **Antes de desplegar: activarlo en el proyecto remoto (Auth > Hooks) y probarlo en staging (50 fallos, luego la contraseña correcta rechazada).** Recuperación de contraseña por email (2026-12-04): salida al bloqueo; **antes de desplegar: SMTP propio, `APP_ORIGIN`, y en Supabase `site_url` = `APP_ORIGIN` con SOLO `<APP_ORIGIN>/api/auth/callback**` como redirección**. Revisión Opus aplicada (sin oráculo de enumeración, destino fijo, `secure_password_change`). Tokens: access 15 min, enlace 30 min (**fijarlos también en el proyecto remoto**). Captcha Cloudflare Turnstile en login/registro/recuperación (2026-12-04): **antes de desplegar, clave secreta real en Supabase (Auth > Bot protection) y claves en Vercel; aviso de privacidad completo pendiente (Cloudflare, EE. UU.)**. `npm run verify` necesita internet. Revisión Opus del captcha aplicada (devolución de la reserva ante captcha rechazado, sonda de arranque contra Supabase, claves de prueba vetadas en Vercel). Decisiones pendientes del propietario: CGNAT (M3), confirmación por email o captcha (N7).
- [x] Subida directa a Supabase Storage con URL firmada (2026-12-05): cierra el límite de 4,5 MB de Vercel para subir y ver originales; análisis previo hasta 4 MB (decisión del propietario). Revisión Opus aplicada (M1, M2, B1 con trigger de inmutabilidad). B2 cerrado (2026-12-05): nombres `<usuario>/<sha256>.<ext>`, tope de 20 sin registrar, limpieza diaria por cron (**`CRON_SECRET` en Vercel**).
- [x] A1 y M3 de la subida directa (2026-12-08): solo el backend registra documentos; el cron reclama los huérfanos antes de borrarlos y un objeto registrado no se puede borrar de Storage. Auditorías Opus aplicadas (sus correcciones no se han reauditado). `npm run verify` salida 0: 478 unitarios, pgTAP, 54 API/RLS, 46 E2E (37 + 2 + 7) (`docs/evidence/gate1-claim-orphans-final-verification.txt`). Abiertos: B1 (mensaje al llegar a 20 sin registrar), B4 (alerta si el cron falla), B5.
- [ ] **Lista de pasos de despliegue del Gate 1: `docs/plan/gate1-deploy-checklist.md`** (Supabase, Cloudflare, Vercel, infraestructura y pruebas en staging). Cumplirla entera antes de desplegar.
- [ ] Bajos de la misma auditoría: limitador cuadrático con >1000 usuarios activos; sin cuota de almacenamiento; tests débiles o sin cubrir. (Resueltos el 2026-12-01: turno ocupado = 503 con `Retry-After`, y la subida espera hasta 20 s frente a 5 s del análisis.)
- [ ] Antes de desplegar: rate limit y turnos en almacén compartido (hoy en memoria por instancia); comprobar el trazado del worker y de pdf.js en el entorno de destino.
- [ ] Decidir si 10 peticiones por minuto bastan para subir nóminas en lote.
- [ ] Inicio de sesión que se queda a veces en `/es/login` (anterior al sprint, ~1 de 300 en igualdad de condiciones; causa sin investigar). Hace fallar E2E de forma intermitente.
- [ ] (2) Decidir si el vínculo manual de contrato debe contar como prueba ALV, tras validar con los documentos reales del Gate 0 (hoy no cuenta).

## Gate 0 y Mejoras Fase 3.1 (docs/tasks/phase-3-gate0-fixes.md)
- [x] Gate 0 ejecutado en local con contratos, nóminas y Kündigung reales (Carejob AG y Servo Personal & Treuhand GmbH).
- [x] T3.7–T3.10 implementadas con TDD en `main` (2026-11-28), solo local, sin despliegue. **Gate 0 completado.**
- [x] Parser contrastado en local con los PDF reales (solo lectura; las fixtures del repo son inventadas). Varios PDF son escaneados sin capa de texto y se introducen a mano.
- [x] Auditoría independiente (subagente Opus) del commit de la fase (2026-11-28): 2 hallazgos altos (cierre por Kündigung, bloqueo del PDF) y 3 medios (reviewer, fixtures, misión posterior) corregidos con test previo. **Correcciones no reauditadas.**
- [ ] Hallazgos bajos abiertos: una carta `pending` no cierra (B2); un contrato directo indefinido anterior a una misión se ignora (B3); la herencia desde el contrato elegido no filtra por estado y la carta puede usar direcciones de documentos pendientes (B6); complejidad cuadrática del motor (B10); mover el render PDF (exportación) a un worker.
- [x] React #418 en Historial y Permiso (2026-11-29): elementos HTML con hijos aplazados en el payload RSC; ver `docs/plan/decisions-phase-3.md` y `docs/evidence/gate1-418-green.txt`.
- Verificación final (`npm run verify`, salida 0, tras las correcciones de la auditoría): 324 unitarios, 222 pgTAP, 20 API/RLS, 32 E2E (26 + 2 + 4), typecheck y lint sin errores.
- [ ] E2E intermitentes (varias ejecuciones previas fallaron): React #418 en `row-actions.spec.ts` (también en `5ac90ff`: 2 de 40); cierre de proceso en Windows (códigos 127 / 3221226505); `review.spec.ts` una vez (30/30 al repetir; se añadió la espera de hidratación a "Confirmar apunte"). Causas sin investigar.
- Decisiones y límites: `docs/plan/decisions-phase-3.md`. Verificación: `docs/evidence/phase3.1-final-verification.txt`.
