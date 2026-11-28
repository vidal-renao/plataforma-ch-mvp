import { z } from "zod";
import { serverClient } from "./supabase/server";

export const fail = (status: number, error: string) => Response.json({ error }, { status });

/** Las escrituras autenticadas por cookie exigen que el origen sea el propio (CSRF). */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return !!origin && !!host && URL.canParse(origin) && new URL(origin).host === host;
}

/** El middleware no cubre /api: cada ruta comprueba la sesión. */
export async function apiSession() {
  const supabase = await serverClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const session = await supabase.auth.getSession();
  return { supabase, user: data.user, token: session.data.session!.access_token };
}

/** RLS limita la consulta al dueño: un id ajeno o mal formado no existe. */
export async function ownDocument(session: NonNullable<Awaited<ReturnType<typeof apiSession>>>, id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const { data } = await session.supabase
    .from("documents")
    .select("id,storage_path,source_type,doc_type,verification_status,open_ended")
    .eq("id", id)
    .eq("user_id", session.user.id)
    .maybeSingle();
  return data as {
    id: string;
    storage_path: string;
    source_type: "pdf" | "image" | "email";
    doc_type: string;
    verification_status: string;
    open_ended: boolean;
  } | null;
}
