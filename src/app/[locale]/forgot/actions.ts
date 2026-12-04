"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { routing } from "@/i18n/routing";
import { guardReset } from "@/lib/parser-budget";
import { recoveryRedirect } from "@/lib/supabase/recovery";
import { serverClient } from "@/lib/supabase/server";

const Form = z.object({ locale: z.enum(routing.locales), email: z.email().max(254) });

/** Duración mínima de la respuesta: enviar el email (solo si la cuenta existe) no debe notarse en el tiempo. */
const MIN_RESPONSE_MS = 1_500;

/** Pide el enlace de recuperación. La respuesta es la misma exista o no la cuenta. */
export async function requestReset(formData: FormData) {
  const started = Date.now();
  const locale = z.enum(routing.locales).catch(routing.defaultLocale).parse(formData.get("locale"));
  const parsed = Form.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(`/${locale}/forgot?error=1`);
  const { email } = parsed.data;
  const request = await headers();
  const guard = await guardReset(request, email);
  if (guard.status === "limited") redirect(`/${locale}/forgot?error=limited`);
  if (guard.status !== "ok") redirect(`/${locale}/forgot?error=1`);
  // fuera de `next dev`, destino fijo (APP_ORIGIN), nunca de cabeceras; Supabase además exige su lista de redirecciones
  const redirectTo = recoveryRedirect(process.env, request.get("origin"), locale);
  if (!redirectTo) redirect(`/${locale}/forgot?error=1`);
  const supabase = await serverClient();
  // flujo PKCE: el verificador queda en una cookie de este navegador; el enlace solo sirve abierto aquí
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
  // un error de Supabase (p. ej. su límite por usuario, que solo salta si la cuenta existe) no se distingue de un
  // envío: sería un oráculo de enumeración
  if (error) console.warn("recovery: reset email not sent");
  await new Promise((r) => setTimeout(r, Math.max(0, MIN_RESPONSE_MS - (Date.now() - started))));
  redirect(`/${locale}/forgot?sent=1`);
}
