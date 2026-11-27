import { setRequestLocale } from "next-intl/server";
import { GuidanceLayers } from "@/components/guidance-layers";
import { HistoryView } from "@/components/history-view";
import { buildGuidance } from "@/domain/guidance";
import { eventDate, loadDataset } from "@/lib/data";
import { requireUser } from "@/lib/session";

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale);
  const data = await loadDataset(supabase, user.id);
  const date = eventDate(data);
  return (
    <>
      <HistoryView data={data} />
      <GuidanceLayers guidance={buildGuidance(data, date)} eventDate={date} />
    </>
  );
}
