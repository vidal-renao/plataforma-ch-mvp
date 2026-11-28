import { z } from "zod";
import { buildDossierModel } from "@/domain/export/model";
import { routing } from "@/i18n/routing";
import { apiSession, fail, sameOrigin } from "@/lib/api";
import { eventDate, loadDataset } from "@/lib/data";
import { renderDossierPdf } from "@/services/export/pdf";

/** EARS-SEC-001: el servidor también exige la aceptación expresa del aviso. */
const Body = z.strictObject({ accepted: z.literal(true), locale: z.enum(routing.locales) });

export async function POST(request: Request) {
  const session = await apiSession();
  if (!session) return fail(401, "unauthorized");
  if (!sameOrigin(request)) return fail(403, "forbidden");
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "disclaimer_required");
  const data = await loadDataset(session.supabase, session.user.id);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich" }).format(new Date());
  const model = buildDossierModel({ accepted: body.data.accepted, data, onDate: eventDate(data), today });
  const messages = (await import(`../../../../messages/${body.data.locale}.json`)).default;
  const pdf = await renderDossierPdf(model, messages);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="dossier-draft.pdf"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
