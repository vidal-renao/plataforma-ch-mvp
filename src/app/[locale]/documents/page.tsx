import { getTranslations, setRequestLocale } from "next-intl/server";
import { DocumentList } from "@/components/document-list";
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
      <DocumentList
        items={documents.map((d) => ({
          id: d.id,
          href: `/${locale}/documents/${d.id}`,
          label: label(d),
          status: d.verification_status,
          statusLabel: values(d.verification_status),
        }))}
      />
      {documents.length === 0 && <p className="mt-2 text-sm">{t("empty")}</p>}
    </section>
  );
}
