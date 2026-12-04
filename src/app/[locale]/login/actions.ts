"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { routing } from "@/i18n/routing";
import { allowSignup, guardSignin } from "@/lib/parser-budget";
import { adminClient } from "@/lib/supabase/admin";
import { serverClient } from "@/lib/supabase/server";

const Form = z.object({
  locale: z.enum(routing.locales),
  intent: z.enum(["signin", "signup"]),
  email: z.email().max(254),
  password: z.string().min(10).max(72),
});

export async function authenticate(formData: FormData) {
  const parsed = Form.safeParse(Object.fromEntries(formData));
  const locale = z.enum(routing.locales).catch(routing.defaultLocale).parse(formData.get("locale"));
  // un único mensaje genérico: no revela si la cuenta existe
  const fail = `/${locale}/login?error=1`;
  if (!parsed.success) redirect(fail);
  const { intent, email, password } = parsed.data;
  if (intent === "signup") {
    // Gate 1, bloqueador 2: límite de altas por IP y subred ANTES de crear nada. El alta pública de Supabase está
    // cerrada (`enable_signup = false`): solo este camino crea cuentas, así que el límite no se puede saltar.
    const allowed = await allowSignup(await headers());
    if (allowed === "limited") redirect(`/${locale}/login?error=limited`);
    if (allowed !== "ok") redirect(fail);
    const { error } = await adminClient().auth.admin.createUser({ email, password, email_confirm: true });
    if (error) redirect(fail);
  }
  // fuerza bruta: Supabase solo ve la IP del servidor; límite propio por cuenta, IP y subred (la cuenta recién
  // creada ya pasó el límite de altas)
  const guard = intent === "signin" ? await guardSignin(await headers(), email) : null;
  if (guard?.status === "limited") redirect(`/${locale}/login?error=too_many`);
  if (guard && guard.status !== "ok") redirect(fail);
  const supabase = await serverClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.session) redirect(fail);
  // acceso correcto: el intento no cuenta
  if (guard?.status === "ok") await guard.charge.settle(0);
  redirect(`/${locale}`);
}

export async function signOut(formData: FormData) {
  const locale = z.enum(routing.locales).catch(routing.defaultLocale).parse(formData.get("locale"));
  const supabase = await serverClient();
  await supabase.auth.signOut();
  redirect(`/${locale}/login`);
}
