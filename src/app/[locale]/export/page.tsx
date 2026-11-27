import { setRequestLocale } from "next-intl/server";
import { ExportForm } from "@/components/export-form";

export default async function ExportPage({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  return <ExportForm />;
}
