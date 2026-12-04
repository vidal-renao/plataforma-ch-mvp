/** Gate 1, bloqueador 2: sin presupuesto de lector, análisis 429 y subida 201 sin análisis (build de producción). */
import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "../e2e/helpers";
import { PAYSLIP, swissPdf } from "../fixtures/swiss-pdf";
import { budgetKey, PARSER_BUDGET } from "../../src/lib/parser-budget";

const origin = "http://localhost:3219";

test("presupuesto agotado: analizar 429 parser_budget con Retry-After; la nómina se guarda sin análisis", async ({ page }) => {
  const account = await createAccount();
  // agota el presupuesto del usuario con la misma función que usa el servidor (clave seudónima, service_role)
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/abuse_budget_take`, {
    method: "POST",
    headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      p_keys: [budgetKey("parse-user", account.id, process.env.ABUSE_KEY_SECRET!)],
      p_limits: [PARSER_BUDGET.userMs],
      p_units: PARSER_BUDGET.userMs,
      p_window_ms: PARSER_BUDGET.windowMs,
    }),
  });
  expect(res.ok).toBe(true);

  await signIn(page, account);
  const buffer = Buffer.from(await swissPdf(PAYSLIP));
  const analyzed = await page.request.post("/api/documents/analyze", {
    headers: { origin },
    multipart: { file: { name: "x.pdf", mimeType: "application/pdf", buffer } },
  });
  expect(analyzed.status()).toBe(429);
  expect(await analyzed.json()).toEqual({ error: "parser_budget" });
  expect(Number(analyzed.headers()["retry-after"])).toBeGreaterThan(0);

  const uploaded = await page.request.post("/api/documents", {
    headers: { origin },
    multipart: {
      file: { name: "x.pdf", mimeType: "application/pdf", buffer },
      doc_type: "lohnabrechnung",
      employer_name: "A AG",
      canton: "BS",
      period_start: "2026-03-01",
      period_end: "2026-03-31",
    },
  });
  expect(uploaded.status()).toBe(201);
  expect(await uploaded.json()).toMatchObject({ proposed: 0, parse_error: "parser_budget" });
});
