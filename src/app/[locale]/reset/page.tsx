import Link from "next/link";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { isRecentRecovery } from "@/lib/supabase/recovery";
import { serverClient } from "@/lib/supabase/server";
import { updatePassword } from "./actions";

export default async function ResetPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("recovery");
  const { error } = await searchParams;
  const { data } = await (await serverClient()).auth.getClaims();

  if (!isRecentRecovery(data?.claims?.amr)) {
    return (
      <section className="card mx-auto max-w-sm">
        <h1>{t("reset_title")}</h1>
        <p role="alert" className="mt-2 text-red-700">{t("expired")}</p>
        <Link href={`/${locale}/forgot`} className="mt-3 inline-block underline">{t("submit")}</Link>
      </section>
    );
  }
  return (
    <section className="card mx-auto max-w-sm">
      <h1>{t("reset_title")}</h1>
      {error && <p role="alert" className="mt-2 text-red-700">{t("save_error")}</p>}
      <form action={updatePassword} className="mt-3 grid gap-3">
        <input type="hidden" name="locale" value={locale} />
        <label>
          {t("password")}
          <input name="password" type="password" autoComplete="new-password" minLength={10} maxLength={72} required className="control" />
        </label>
        <button className="btn-primary">{t("save")}</button>
      </form>
    </section>
  );
}
