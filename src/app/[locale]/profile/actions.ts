"use server";

import { revalidatePath } from "next/cache";
import { apiSession } from "@/lib/api";
import { parsePermit } from "@/services/review/permit";

export type PermitResult = { error: "" | "invalid" | "failed" };

/**
 * Un perfil por usuario: se actualiza el existente. La base de datos anula la verificación del revisor si
 * cambian los datos y la conserva si no cambian.
 */
export async function savePermit(form: FormData): Promise<PermitResult> {
  const session = await apiSession();
  if (!session) return { error: "failed" };
  const permit = parsePermit(Object.fromEntries(form));
  if (!permit) return { error: "invalid" };
  const { supabase, user } = session;

  const existing = await supabase.from("permit_profiles").select("id").eq("user_id", user.id).order("id").limit(1);
  if (existing.error) return { error: "failed" };
  const id = existing.data[0]?.id as string | undefined;
  const { error } = id
    ? await supabase.from("permit_profiles").update(permit).eq("id", id).eq("user_id", user.id)
    : await supabase.from("permit_profiles").insert({ ...permit, user_id: user.id });
  revalidatePath("/[locale]", "layout");
  return error ? { error: "failed" } : { error: "" };
}
