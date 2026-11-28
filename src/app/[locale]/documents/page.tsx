import { getTranslations, setRequestLocale } from "next-intl/server";
import { StatusBadge } from "@/components/status-badge";
import { UploadForm } from "@/components/upload-form";
import { loadDataset } from "@/lib/data";
import { requireUser } from "@/lib/session";

export default async function DocumentsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale);
  const { documents } = await loadDataset(supabase, user.id);
  const t = await getTranslations("documents");
  const items = await getTranslations("guidance.items");
  const values = await getTranslations("history.values");
  const label = (d: (typeof documents)[number]) =>
    `${items(d.doc_type)} · ${d.employer_name} · ${d.period_start} – ${d.period_end ?? "∞"}`;

  return (
    <section>
      <h1>{t("title")}</h1>
      <UploadForm
        contracts={documents
          .filter((d) => d.contract_type)
          .map((d) => ({ id: d.id, label: label(d), target_company: d.target_company, mission_reference: d.mission_reference ?? null }))}
      />
      <ul className="card mt-4 divide-y divide-slate-200 text-sm empty:hidden">
        {documents.map((d) => (
          <li key={d.id} data-testid="document-row" data-status={d.verification_status} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <a className="btn-link min-w-0 break-words" href={`/${locale}/documents/${d.id}`}>{label(d)}</a>
            <StatusBadge status={d.verification_status} label={values(d.verification_status)} />
          </li>
        ))}
      </ul>
      {documents.length === 0 && <p className="mt-2 text-sm">{t("empty")}</p>}
    </section>
  );
}
