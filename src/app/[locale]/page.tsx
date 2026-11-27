import { setRequestLocale } from "next-intl/server";
import { GuidanceLayers } from "@/components/guidance-layers";
import { HistoryView } from "@/components/history-view";
import { buildGuidance } from "@/domain/guidance";
import { demo } from "@/lib/demo-data";

/** Fecha del evento de la demostración; con datos reales la elegirá el usuario. */
const EVENT_DATE = "2026-03-31";

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  return (
    <>
      <HistoryView />
      <GuidanceLayers guidance={buildGuidance(demo, EVENT_DATE)} eventDate={EVENT_DATE} />
    </>
  );
}
