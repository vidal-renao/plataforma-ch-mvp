"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { routing } from "@/i18n/routing";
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
  const supabase = await serverClient();
  const { data, error } =
    intent === "signup"
      ? await supabase.auth.signUp({ email, password })
      : await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.session) redirect(fail);
  redirect(`/${locale}`);
}

export async function signOut(formData: FormData) {
  const locale = z.enum(routing.locales).catch(routing.defaultLocale).parse(formData.get("locale"));
  const supabase = await serverClient();
  await supabase.auth.signOut();
  redirect(`/${locale}/login`);
}
