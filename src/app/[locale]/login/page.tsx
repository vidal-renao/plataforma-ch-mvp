import Link from "next/link";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { authenticate } from "./actions";

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("auth");
  const { error } = await searchParams;

  return (
    <section className="card mx-auto max-w-sm">
      <h1>{t("title")}</h1>
      {error && <p role="alert" className="mt-2 text-red-700">{t(error === "limited" || error === "too_many" ? error : "error")}</p>}
      <form action={authenticate} className="mt-3 grid gap-3">
        <input type="hidden" name="locale" value={locale} />
        <label>
          {t("email")}
          <input name="email" type="email" autoComplete="email" required className="control" />
        </label>
        <label>
          {t("password")}
          <input name="password" type="password" autoComplete="current-password" minLength={10} maxLength={72} required className="control" />
        </label>
        <button name="intent" value="signin" className="btn-primary">{t("signin")}</button>
        <button name="intent" value="signup" className="btn">{t("signup")}</button>
      </form>
      <Link href={`/${locale}/forgot`} className="mt-3 inline-block underline">{t("forgot")}</Link>
    </section>
  );
}
