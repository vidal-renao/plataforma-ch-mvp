import { NextResponse } from "next/server";
import { safeRecoveryLocale } from "@/lib/supabase/recovery";
import { serverClient } from "@/lib/supabase/server";

/**
 * Destino del enlace de recuperación (flujo PKCE): canjea el código por la sesión, que solo existe en el navegador
 * que pidió el enlace, y lleva a fijar la contraseña. El destino es fijo; de la URL solo se toma el idioma.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const locale = safeRecoveryLocale(url.searchParams.get("locale"));
  const code = url.searchParams.get("code");
  const ok = !!code && !(await (await serverClient()).auth.exchangeCodeForSession(code)).error;
  return NextResponse.redirect(new URL(ok ? `/${locale}/reset` : `/${locale}/forgot?error=link`, request.url));
}
