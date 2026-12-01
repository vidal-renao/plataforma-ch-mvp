# Plataforma de Orientación Administrativa CH (MVP, Basel-Stadt)

Herramienta de orientación; no es asesoría jurídica ni resolución oficial. **No desplegar sin Gate 1.**

**Requiere Node.js >= 24** (el parser de PDF usa el modelo de permisos `--permission`, estable desde Node 24; el despliegue en destino debe cumplirlo).

```
npm install
# copiar .env.example a .env.local con los valores de: npx supabase status -o env
npm run dev            # http://localhost:3000/de
npm run test           # Vitest
npm run typecheck
npm run lint
npx supabase start     # requiere Docker; puertos 553xx
npx supabase db reset && npx supabase test db
npm run test:rls       # aislamiento con JWT reales (requiere supabase start)
npm run test:e2e       # compila y ejecuta Playwright (puertos 3217, 3218 y 3219)
npm run verify         # batería completa (requiere supabase start)
```
