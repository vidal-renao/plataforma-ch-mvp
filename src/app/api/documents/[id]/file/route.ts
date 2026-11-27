import { apiSession, fail, ownDocument } from "@/lib/api";
import { detectFileType } from "@/services/verification/file-signature";

/** Original, solo para su dueño (se descarga con su sesión). El tipo se deduce de los bytes. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await apiSession();
  if (!session) return fail(401, "unauthorized");
  const document = await ownDocument(session, (await params).id);
  if (!document) return fail(404, "not_found");
  const { data, error } = await session.supabase.storage.from("documents").download(document.storage_path);
  if (error) return fail(404, "not_found");
  const bytes = await data.arrayBuffer();
  const type = detectFileType(new Uint8Array(bytes));
  const inline = type && type.source_type !== "email";
  return new Response(bytes, {
    headers: {
      "Content-Type": inline ? type.mime : "application/octet-stream",
      "Content-Disposition": inline ? "inline" : "attachment",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}
