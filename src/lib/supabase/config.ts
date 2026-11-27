/** Gate 1: solo se admite Supabase local. Un proyecto remoto requiere aprobación y cambiar este código. */
export function supabaseConfig(env: { url: string | undefined; anonKey: string | undefined }) {
  const { url, anonKey } = env;
  if (!url || !anonKey) throw new Error("Supabase is not configured");
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
    throw new Error("remote Supabase is blocked until Gate 1");
  }
  return { url, anonKey };
}

/** Next sustituye NEXT_PUBLIC_* en compilación solo con este acceso literal. */
export const publicConfig = () =>
  supabaseConfig({ url: process.env.NEXT_PUBLIC_SUPABASE_URL, anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY });
