import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ContractLinks } from "@/components/contract-links";
import { ReviewScreen } from "@/components/review-screen";
import { isContract, matchContracts } from "@/domain/rules/contract-gate";
import { loadDataset } from "@/lib/data";
import { requireUser } from "@/lib/session";
import { localParsing } from "@/lib/upload-request";
import { formatDate } from "@/services/review/display";
import { EXTERNAL_PROVIDER } from "@/services/extraction/consent";

export default async function ReviewPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale);
  const { documents, entries, links } = await loadDataset(supabase, user.id);
  const document = documents.find((d) => d.id === id);
  if (!document) notFound();
  // solo un booleano al cliente: ni el entorno ni el SDK llegan al navegador
  const external = process.env.EXTRACTION_PROVIDER === EXTERNAL_PROVIDER;
  const medical = external && document.doc_type === "arztzeugnis";
  const items = await getTranslations("guidance.items");
  const option = (d: (typeof documents)[number]) => ({
    id: d.id,
    label: `${items(d.doc_type)} · ${d.employer_name} · ${formatDate(d.period_start)} – ${d.period_end ? formatDate(d.period_end) : "∞"}`,
  });
  const matched = isContract(document)
    ? []
    : matchContracts(document, documents, links).map((c) => ({
        ...option(c),
        origin: links.some((l) => l.document_id === id && l.contract_document_id === c.id)
          ? ("manual" as const)
          : document.contract_document_id === c.id
            ? ("upload" as const)
            : ("auto" as const),
      }));
  const notice = document.doc_type === "termination_notice";
  const available = documents
    .filter(
      (d) =>
        d.id !== id &&
        isContract(d) &&
        d.verification_status !== "rejected" &&
        // en una Kündigung también se puede fijar un contrato que ya cruza solo
        !matched.some((m) => m.id === d.id && !(notice && m.origin === "auto")),
    )
    .map(option);

  return (
    <>
      <ReviewScreen autoExtract={localParsing() && document.source_type === "pdf"} externalExtraction={external && !medical} extractionBlocked={medical} key={document.id} document={document} entries={entries.filter((e) => e.document_id === id)} />
      {!isContract(document) && <ContractLinks documentId={id} matched={matched} available={available} notice={notice} />}
    </>
  );
}
