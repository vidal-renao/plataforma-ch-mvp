"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { routing } from "@/i18n/routing";
import { attemptReset } from "@/lib/auth-attempts";
import { recoveryRedirect } from "@/lib/supabase/recovery";
import { serverClient } from "@/lib/supabase/server";
import { TURNSTILE_FIELD } from "@/lib/turnstile";

const Form = z.object({ locale: z.enum(routing.locales), email: z.email().max(254), [TURNSTILE_FIELD]: z.string().min(1).max(2048) });

/** Duración mínima de la respuesta: enviar el email (solo si la cuenta existe) no debe notarse en el tiempo. */
const MIN_RESPONSE_MS = 1_500;

/** Pide el enlace de recuperación. La respuesta es la misma exista o no la cuenta. */
export async function requestReset(formData: FormData) {
  const started = Date.now();
  const locale = z.enum(routing.locales).catch(routing.defaultLocale).parse(formData.get("locale"));
  const parsed = Form.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(`/${locale}/forgot?error=${parsed.error.issues.some((i) => i.path[0] === TURNSTILE_FIELD) ? "captcha" : "1"}`);
  const { email, [TURNSTILE_FIELD]: captchaToken } = parsed.data;
  const request = await headers();
  // fuera de `next dev`, destino fijo (APP_ORIGIN), nunca de cabeceras; Supabase además exige su lista de redirecciones
  const redirectTo = recoveryRedirect(process.env, request.get("origin"), locale);
  if (!redirectTo) redirect(`/${locale}/forgot?error=1`);
  const supabase = await serverClient();
  // límite por dirección, IP y subred; un captcha rechazado (se comprueba antes de buscar la cuenta) no cuenta y
  // decirlo no revela nada; cualquier otro error de Supabase se responde como enviado (sin oráculo)
  const outcome = await attemptReset({
    headers: request,
    email,
    // flujo PKCE: el verificador queda en una cookie de este navegador; el enlace solo sirve abierto aquí
    send: async () => {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo, captchaToken });
      return { ok: !error, code: error?.code };
    },
  });
  if (outcome === "limited") redirect(`/${locale}/forgot?error=limited`);
  if (outcome === "captcha") redirect(`/${locale}/forgot?error=captcha`);
  if (outcome !== "sent") redirect(`/${locale}/forgot?error=1`);
  await new Promise((r) => setTimeout(r, Math.max(0, MIN_RESPONSE_MS - (Date.now() - started))));
  redirect(`/${locale}/forgot?sent=1`);
}
