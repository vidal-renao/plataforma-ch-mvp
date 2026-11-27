import { setRequestLocale } from "next-intl/server";
import { ExportForm } from "@/components/export-form";
import { loadDataset } from "@/lib/data";
import { requireUser } from "@/lib/session";

export default async function ExportPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale);
  return <ExportForm data={await loadDataset(supabase, user.id)} />;
}
