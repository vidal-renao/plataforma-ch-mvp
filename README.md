# Plataforma de Orientación Administrativa CH (MVP, Basel-Stadt)

![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-RLS-3ECF8E?logo=supabase&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-E2E-2EAD33?logo=playwright&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-tests-6E9F18?logo=vitest&logoColor=white)
![Node](https://img.shields.io/badge/Node.js-%3E%3D24-339933?logo=nodedotjs&logoColor=white)

> An administrative orientation tool for residents of Basel-Stadt. It is not legal advice and not an official decision.

**Resumen (ES):** Herramienta de orientación administrativa para Basel-Stadt, en fase MVP. Ayuda a orientarse en trámites; no es asesoría jurídica ni resolución oficial. Incluye pruebas de aislamiento RLS con JWT reales y pruebas E2E con Playwright.

## Scope and disclaimer

This is an **orientation tool**. It does not give legal advice and does not replace an official decision. Users should confirm any information with the responsible authority. `[PENDIENTE DE CONFIRMAR: lista de trámites y temas cubiertos en el MVP]`

## Technical highlights

- **Tenant and user isolation tested with real JWTs:** `npm run test:rls` requires a local Supabase stack.
- **Database tests:** `npx supabase test db` after `supabase db reset`.
- **End-to-end tests:** Playwright on three dedicated ports.
- **PDF parsing:** uses Node's permission model, which requires Node.js 24 or later.
- **Evidence:** test results of each task are recorded in `docs/evidence/`.

## Getting started

Requirements: Node.js 24 or later, Docker (for the local Supabase stack).

```bash
npm install
# copy .env.example to .env.local, using the values from: npx supabase status -o env
npm run dev            # http://localhost:3000/de
npm run test           # unit tests (Vitest)
npm run typecheck
npm run lint
npx supabase start
npx supabase db reset && npx supabase test db
npm run test:rls
npm run test:e2e
npm run verify         # full suite (requires supabase start)
```

## Deployment

Do not deploy before **Gate 1** (internal release gate). `[PENDIENTE DE CONFIRMAR: estado del Gate 1]`

## Security and privacy

- Row-level security is tested against real JWTs, not only against mock data.
- The tool is designed to avoid storing personal data beyond what the orientation requires. `[PENDIENTE DE CONFIRMAR: política de retención y datos tratados]`
- Do not commit `.env.local` or real Supabase keys.

## Author

Built by **Vidal Reñao Lopelo** · [Portfolio](https://vidal-pro-portfolio.vercel.app/en) · [LinkedIn](https://www.linkedin.com/in/vidalrenao/)

## License

© VIDAL ECOSYSTEM. All rights reserved.
