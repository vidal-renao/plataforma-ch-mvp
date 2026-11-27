import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { publicConfig } from "./config";
import { cookieOptions } from "./cookies";

/** Cliente con la sesión del usuario: todas las consultas pasan por RLS. */
export async function serverClient() {
  const store = await cookies();
  const { url, anonKey } = publicConfig();
  return createServerClient(url, anonKey, {
    cookieOptions,
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // En un Server Component no se pueden escribir cookies: las renueva el middleware.
        }
      },
    },
  });
}
