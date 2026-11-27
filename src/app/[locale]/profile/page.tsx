import { setRequestLocale } from "next-intl/server";
import { GuidanceLayers } from "@/components/guidance-layers";
import { PermitForm } from "@/components/permit-form";
import { buildGuidance } from "@/domain/guidance";
import { eventDate, loadDataset } from "@/lib/data";
import { requireUser } from "@/lib/session";

export default async function ProfilePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { supabase, user } = await requireUser(locale);
  const data = await loadDataset(supabase, user.id);
  const date = eventDate(data);
  return (
    <>
      <PermitForm permit={data.permit} />
      <GuidanceLayers guidance={buildGuidance(data, date)} eventDate={date} />
    </>
  );
}
