"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { routing } from "@/i18n/routing";
import { clearSigninFailures } from "@/lib/parser-budget";
import { adminClient } from "@/lib/supabase/admin";
import { isRecentRecovery } from "@/lib/supabase/recovery";
import { serverClient } from "@/lib/supabase/server";

const Form = z.object({ locale: z.enum(routing.locales), password: z.string().min(10).max(72) });

/** Fija la contraseña nueva. Solo con la sesión reciente del enlace del email (no con un inicio de sesión normal). */
export async function updatePassword(formData: FormData) {
  const locale = z.enum(routing.locales).catch(routing.defaultLocale).parse(formData.get("locale"));
  const parsed = Form.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(`/${locale}/reset?error=1`);
  const supabase = await serverClient();
  // getClaims verifica la firma del token: las claims no vienen sin comprobar de la cookie
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub || !isRecentRecovery(claims.amr)) redirect(`/${locale}/reset`);
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) redirect(`/${locale}/reset?error=1`);

  // levantar los bloqueos por fuerza bruta (hook y acción): un fallo aquí no deshace el cambio, solo caducan solos
  const { error: cleared } = await adminClient().from("auth_password_failures").delete().eq("user_id", claims.sub);
  if (cleared) console.warn("recovery: password failures not cleared");
  if (typeof claims.email === "string") await clearSigninFailures(claims.email);
  // quien tuviera la contraseña anterior pierde sus sesiones
  // (los access token ya emitidos siguen valiendo hasta su caducidad, `jwt_expiry`)
  const { error: others } = await supabase.auth.signOut({ scope: "others" });
  if (others) console.warn("recovery: other sessions not signed out");
  redirect(`/${locale}`);
}
