import { apiSession, fail, ownDocument } from "@/lib/api";
import { publicConfig } from "@/lib/supabase/config";

/** Tipo según la extensión de la ruta (la fija el servidor), no la cabecera guardada; el correo se descarga. */
const INLINE: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg" };

/**
 * Original, solo para su dueño (se lee con su sesión). Gate 1: la respuesta va en STREAMING desde Storage (Vercel
 * limita a 4,5 MB las respuestas que no lo son) y nunca como URL firmada (quedaría un enlace válido en el historial).
 * El tipo sale de la extensión de la ruta (revisión Opus M2); `nosniff` y `sandbox` cubren un contenido que no
 * coincida (subido por REST saltándose el servidor).
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await apiSession();
  if (!session) return fail(401, "unauthorized");
  const document = await ownDocument(session, (await params).id);
  if (!document) return fail(404, "not_found");
  const { url, anonKey } = publicConfig();
  const path = document.storage_path.split("/").map(encodeURIComponent).join("/");
  const upstream = await fetch(`${url}/storage/v1/object/authenticated/documents/${path}`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${session.token}` },
    cache: "no-store",
  }).catch(() => null);
  if (!upstream?.ok || !upstream.body) return fail(404, "not_found");
  const inline = INLINE[document.storage_path.split(".").pop() ?? ""];
  return new Response(upstream.body, {
    headers: {
      "Content-Type": inline ?? "application/octet-stream",
      "Content-Disposition": inline ? "inline" : "attachment",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}
