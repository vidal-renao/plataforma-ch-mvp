import { createClient } from "@supabase/supabase-js";
import { publicConfig } from "./config";

/** SOLO SERVIDOR. La clave service_role nunca lleva el prefijo NEXT_PUBLIC_. */
export function serviceKey(): string {
  if (typeof window !== "undefined") throw new Error("server only");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Supabase is not configured");
  return key;
}

export const adminClient = () =>
  createClient(publicConfig().url, serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });
