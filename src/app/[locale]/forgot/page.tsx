import Link from "next/link";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Turnstile } from "@/components/turnstile";
import { requestReset } from "./actions";

const ERRORS = new Set(["limited", "link", "captcha"]);

export default async function ForgotPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ sent?: string; error?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("recovery");
  const auth = await getTranslations("auth");
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const { sent, error } = await searchParams;

  return (
    <section className="card mx-auto max-w-sm">
      <h1>{t("title")}</h1>
      <p className="mt-2">{t("intro")}</p>
      {sent && <p role="status" className="mt-2 text-green-800">{t("sent")}</p>}
      {error && <p role="alert" className="mt-2 text-red-700">{t(ERRORS.has(error) ? error : "error")}</p>}
      <form action={requestReset} className="mt-3 grid gap-3">
        <input type="hidden" name="locale" value={locale} />
        <label>
          {t("email")}
          <input name="email" type="email" autoComplete="email" required className="control" />
        </label>
        {siteKey && <Turnstile siteKey={siteKey} notice={auth("captcha_notice")} />}
        <button className="btn-primary">{t("submit")}</button>
      </form>
      <Link href={`/${locale}/login`} className="mt-3 inline-block underline">{t("back")}</Link>
    </section>
  );
}
