/**
 * Gate 1: recuperación de contraseña. Una cuenta bloqueada por el hook (50 fallos directos contra Supabase) pide
 * el enlace, lo abre en el mismo navegador, fija otra contraseña y vuelve a entrar; la anterior ya no sirve.
 */
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { CAPTCHA, captchaReady, createAccount, signIn } from "./helpers";

const api = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;
const mailpit = () => process.env.MAILPIT_URL!;

const tokenAttempt = (email: string, password: string) =>
  fetch(`${api()}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, "Content-Type": "application/json" },
    // con captcha válido: lo que se prueba es el hook
    body: JSON.stringify({ email, password, ...CAPTCHA }),
  });

/** Enlace del último email de recuperación recibido por esa dirección (Mailpit de Supabase local). */
async function recoveryLink(email: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const search = (await (await fetch(`${mailpit()}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json()) as {
      messages?: { ID: string }[];
    };
    const id = search.messages?.[0]?.ID;
    if (id) {
      const message = (await (await fetch(`${mailpit()}/api/v1/message/${id}`)).json()) as { HTML: string };
      const href = /href="([^"]*\/auth\/v1\/verify[^"]*)"/.exec(message.HTML)?.[1];
      if (href) return href.replaceAll("&amp;", "&");
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("sin email de recuperación");
}

async function requestLink(page: Page, email: string) {
  await page.goto("/es/login");
  await page.getByRole("link", { name: "¿Olvidaste la contraseña?" }).click();
  await expect(page).toHaveURL("/es/forgot");
  await page.locator('input[name="email"]').fill(email);
  await captchaReady(page);
  await page.getByRole("button", { name: "Enviar enlace" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Si la cuenta existe" })).toBeVisible();
}

test("cuenta bloqueada: el enlace del email permite fijar otra contraseña y volver a entrar", async ({ page }) => {
  test.setTimeout(120_000);
  const account = await createAccount();
  for (let i = 0; i < 50; i++) expect((await tokenAttempt(account.email, randomUUID())).ok).toBe(false);
  expect((await tokenAttempt(account.email, account.password)).ok).toBe(false);

  await requestLink(page, account.email);
  await page.goto(await recoveryLink(account.email));
  await expect(page).toHaveURL("/es/reset");
  const password = randomUUID();
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(page.getByTestId("sign-out")).toBeVisible({ timeout: 15_000 });

  // el bloqueo se levanta y la contraseña anterior deja de servir
  await page.getByTestId("sign-out").click();
  await expect(page).toHaveURL("/es/login");
  await signIn(page, { ...account, password });
  expect((await tokenAttempt(account.email, account.password)).ok).toBe(false);
});

test("una sesión de inicio de sesión normal no puede cambiar la contraseña sin el enlace", async ({ page }) => {
  const account = await createAccount();
  await signIn(page, account);
  await page.goto("/es/reset");
  await expect(page.getByRole("alert").filter({ hasText: "El enlace ha caducado" })).toBeVisible();
  await expect(page.locator('input[name="password"]')).toHaveCount(0);
});

test("pedir el enlace para un email inexistente da la misma respuesta", async ({ page }) => {
  await requestLink(page, `${randomUUID()}@example.test`);
});

test("pedir dos enlaces seguidos para una cuenta existente: siempre la misma respuesta (sin oráculo por el límite de Supabase)", async ({ page }) => {
  const account = await createAccount();
  await requestLink(page, account.email);
  await requestLink(page, account.email);
});
