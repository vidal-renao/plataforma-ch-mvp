import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { ReviewScreen } from "@/components/review-screen";
import { loadDataset } from "@/lib/data";
import { requireUser } from "@/lib/session";

export default async function ReviewPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale);
  const { documents, entries } = await loadDataset(supabase, user.id);
  const document = documents.find((d) => d.id === id);
  if (!document) notFound();
  return <ReviewScreen key={document.id} document={document} entries={entries.filter((e) => e.document_id === id)} />;
}
