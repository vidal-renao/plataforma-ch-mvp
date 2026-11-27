import { redirect } from "next/navigation";
import { serverClient } from "./supabase/server";

/** Segunda comprobación además del middleware: ninguna página confía solo en él. */
export async function requireUser(locale: string) {
  const supabase = await serverClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(`/${locale}/login`);
  return { supabase, user: data.user };
}
