/**
 * React #418 intermitente (Historial, Permiso).
 * Observado: el payload RSC traía elementos HTML con un hijo aplazado (`$L…`) y la pila del error terminaba en
 * uno de ellos. Hipótesis: el React incluido en Next 15.5 pierde el cursor si ese trozo aún no está disponible.
 * La condición observada se comprueba aquí sin azar; revisar al actualizar Next.
 */
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { seedDemoAccount, signIn } from "./helpers";

/** Elementos HTML del payload RSC con algún hijo aplazado. */
function deferredChildren(html: string): string[] {
  const flight = [...html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)]
    .map((m) => JSON.parse(`"${m[1]}"`) as string)
    .join("");
  const found: string[] = [];
  const isElement = (node: unknown): node is [string, unknown, unknown, { children?: unknown; className?: string }] =>
    Array.isArray(node) && node[0] === "$";
  /** Hijos directos de un elemento: un elemento hijo cuenta como uno, no se aplana. */
  const childrenOf = (node: unknown): unknown[] => (isElement(node) || !Array.isArray(node) ? [node] : node.flatMap(childrenOf));
  const walk = (node: unknown) => {
    if (isElement(node)) {
      const [, type, , props] = node;
      if (typeof type === "string" && /^[a-z]/.test(type) && childrenOf(props?.children).some((c) => typeof c === "string" && /^\$L[0-9a-f]+$/.test(c))) {
        found.push(`${type}.${String(props.className ?? "").slice(0, 25)}`);
      }
      walk(props);
    } else if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === "object") Object.values(node).forEach(walk);
  };
  for (const row of flight.split("\n")) {
    const json = row.slice(row.indexOf(":") + 1);
    if (!json.startsWith("[") && !json.startsWith("{")) continue;
    try {
      walk(JSON.parse(json));
    } catch {
      // filas de texto o de importación: no son árboles de elementos
    }
  }
  return found;
}

/** Documentos suficientes para que una lista pintada en el servidor supere una fila. */
async function addDocuments(userId: string, count: number) {
  const rows = Array.from({ length: count }, (_, i) => ({
    user_id: userId,
    source_type: "pdf",
    storage_path: `${userId}/${randomUUID()}.pdf`,
    doc_type: "lohnabrechnung",
    employer_name: `Muster Temporär AG ${i}`,
    canton: "BS",
    period_start: "2026-03-01",
    period_end: "2026-03-31",
  }));
  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/documents`, {
    method: "POST",
    headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY!}`, "Content-Type": "application/json" },
    body: JSON.stringify(rows),
  });
  expect(res.ok).toBe(true);
}

const watch = (page: Page) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${page.url()} ${e.message.slice(0, 80)}`));
  page.on("console", (m) => {
    if (/#41[89]|#42[0-9]|hydrat/i.test(m.text())) errors.push(`${page.url()} ${m.text().slice(0, 80)}`);
  });
  return errors;
};

/** Contenido propio de cada página: un redireccionamiento (p. ej. al login) no puede pasar en vacío. */
async function expectContent(page: Page, path: string) {
  expect(new URL(page.url()).pathname, "redirección inesperada").toBe(path);
  const section = path.split("/")[2] ?? "";
  const marker = { "": "ledger-row", documents: "document-row", export: "disclaimer", profile: "permit-save" }[section]!;
  await expect(page.getByTestId(marker).first()).toBeVisible();
  // las cuatro capas: el árbol que provocaba el error
  if (section === "" || section === "profile") await expect(page.getByTestId("layer-interpretation")).toBeVisible();
}

test("ningún elemento HTML llega con hijos aplazados y la consola queda limpia", async ({ page }) => {
  const errors = watch(page);
  const account = (await seedDemoAccount()) as Awaited<ReturnType<typeof seedDemoAccount>> & { token: string };
  await addDocuments(account.id, 60);
  await signIn(page, account);
  for (const path of ["/es", "/es/documents", "/es/export", "/es/profile", "/de", "/en/profile"]) {
    const response = await page.goto(path);
    expect(response!.status(), path).toBe(200);
    await expectContent(page, path);
    expect(deferredChildren(await response!.text()), path).toEqual([]);
    await page.waitForLoadState("networkidle");
  }
  // la ficha de revisión de un documento
  await page.goto("/es/documents");
  await page.getByTestId("document-row").first().getByRole("link").click();
  await expect(page.getByTestId("document-status")).toBeVisible();
  const reviewPath = new URL(page.url()).pathname;
  expect(reviewPath).toMatch(/^\/es\/documents\/[0-9a-f-]{36}$/);
  const review = await page.reload();
  expect(new URL(page.url()).pathname).toBe(reviewPath);
  await expect(page.getByTestId("document-status")).toBeVisible();
  expect(deferredChildren(await review!.text()), "revisión").toEqual([]);
  await page.waitForLoadState("networkidle");
  // la condición real: Historial recién cargado, varias veces
  for (let i = 0; i < 5; i++) {
    await page.goto("/es");
    await expectContent(page, "/es");
    await page.waitForLoadState("networkidle");
  }
  expect(errors).toEqual([]);
});
