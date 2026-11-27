import { createServerClient } from "@supabase/ssr";
import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { publicConfig } from "./lib/supabase/config";
import { cookieOptions } from "./lib/supabase/cookies";
import { loginRedirect } from "./lib/supabase/routes";

const intl = createMiddleware(routing);

export default async function middleware(request: NextRequest) {
  const response = intl(request);
  const locale = request.nextUrl.pathname.split("/")[1];
  // sin prefijo de idioma, next-intl redirige primero
  if (!routing.locales.some((l) => l === locale)) return response;

  const { url, anonKey } = publicConfig();
  const supabase = createServerClient(url, anonKey, {
    cookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value, options } of list) {
          request.cookies.set(name, value);
          response.cookies.set(name, value, options);
        }
      },
    },
  });
  const { data } = await supabase.auth.getUser();
  const target = loginRedirect(request.nextUrl.pathname, !!data.user);
  if (!target) return response;
  const redirect = NextResponse.redirect(new URL(target, request.url));
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
  return redirect;
}

export const config = { matcher: ["/((?!api|_next|.*\\..*).*)"] };
