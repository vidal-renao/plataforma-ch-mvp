import { adminClient } from "@/lib/supabase/admin";
import { cleanupOrphans, cronAuthorized } from "@/services/ingestion/storage-cleanup";

/** Cron diario de Vercel: borra los objetos de Storage sin documento registrado de más de 24 h. */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const admin = adminClient();
  try {
    const removed = await cleanupOrphans({
      list: async (olderThanS, limit) => {
        const { data, error } = await admin.rpc("documents_claim_orphans", { p_older_than_s: olderThanS, p_limit: limit });
        if (error) throw new Error("orphan listing failed");
        return data as string[];
      },
      remove: async (paths) => {
        const { data, error } = await admin.storage.from("documents").remove(paths);
        if (error) throw new Error("orphan removal failed");
        return data?.length ?? 0;
      },
      release: async (paths) => {
        const { error } = await admin.rpc("documents_release_claims", { p_paths: paths });
        if (error) throw new Error("claim release failed");
      },
    });
    return Response.json({ removed });
  } catch (error) {
    console.error("storage cleanup:", error instanceof Error ? error.message : "unknown");
    return Response.json({ error: "cleanup_failed" }, { status: 500 });
  }
}
