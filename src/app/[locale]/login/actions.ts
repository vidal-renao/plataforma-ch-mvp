"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { routing } from "@/i18n/routing";
import { clientIp } from "@/lib/client-ip";
import { attemptSignin } from "@/lib/auth-attempts";
import { allowSignup } from "@/lib/parser-budget";
import { adminClient } from "@/lib/supabase/admin";
import { serverClient } from "@/lib/supabase/server";
import { TURNSTILE_FIELD, verifyTurnstile } from "@/lib/turnstile";

const Form = z.object({
  locale: z.enum(routing.locales),
  intent: z.enum(["signin", "signup"]),
  email: z.email().max(254),
  password: z.string().min(10).max(72),
  // Gate 1: token del captcha (Cloudflare Turnstile)
  [TURNSTILE_FIELD]: z.string().min(1).max(2048),
});

export async function authenticate(formData: FormData) {
  const parsed = Form.safeParse(Object.fromEntries(formData));
  const locale = z.enum(routing.locales).catch(routing.defaultLocale).parse(formData.get("locale"));
  // un único mensaje genérico: no revela si la cuenta existe
  const fail = `/${locale}/login?error=1`;
  if (!parsed.success) redirect(parsed.error.issues.some((i) => i.path[0] === TURNSTILE_FIELD) ? `/${locale}/login?error=captcha` : fail);
  const { intent, email, password, [TURNSTILE_FIELD]: captchaToken } = parsed.data;
  if (intent === "signup") {
    // la cuenta se crea con la API de administración (sin captcha de Supabase): se comprueba aquí, antes de nada
    const request = await headers();
    if (!(await verifyTurnstile(captchaToken, { remoteip: clientIp(request, process.env.TRUSTED_IP_HEADER) }))) {
      redirect(`/${locale}/login?error=captcha`);
    }
    // Gate 1, bloqueador 2: límite de altas por IP y subred ANTES de crear nada. El alta pública de Supabase está
    // cerrada (`enable_signup = false`): solo este camino crea cuentas, así que el límite no se puede saltar.
    const allowed = await allowSignup(await headers());
    if (allowed === "limited") redirect(`/${locale}/login?error=limited`);
    if (allowed !== "ok") redirect(fail);
    const { error } = await adminClient().auth.admin.createUser({ email, password, email_confirm: true });
    if (error) redirect(fail);
    // el token del captcha ya se usó: la persona inicia sesión con uno nuevo
    redirect(`/${locale}/login?created=1`);
  }
  // fuerza bruta: Supabase solo ve la IP del servidor; límite propio por cuenta, IP y subred. Un acceso correcto o
  // un captcha rechazado no cuentan. Supabase comprueba el captcha antes que las credenciales: decirlo no revela si
  // la cuenta existe.
  const supabase = await serverClient();
  const outcome = await attemptSignin({
    headers: await headers(),
    email,
    signIn: async () => {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password, options: { captchaToken } });
      return { ok: !error && !!data.session, code: error?.code };
    },
  });
  if (outcome === "limited") redirect(`/${locale}/login?error=too_many`);
  if (outcome === "captcha") redirect(`/${locale}/login?error=captcha`);
  if (outcome !== "ok") redirect(fail);
  redirect(`/${locale}`);
}

export async function signOut(formData: FormData) {
  const locale = z.enum(routing.locales).catch(routing.defaultLocale).parse(formData.get("locale"));
  const supabase = await serverClient();
  await supabase.auth.signOut();
  redirect(`/${locale}/login`);
}
