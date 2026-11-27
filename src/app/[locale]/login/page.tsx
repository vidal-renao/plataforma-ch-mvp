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
  const control = "mt-1 block w-full rounded border border-slate-300 p-1";

  return (
    <section className="max-w-sm">
      <h1 className="text-xl font-semibold">{t("title")}</h1>
      {(await searchParams).error && <p role="alert" className="mt-2 text-red-700">{t("error")}</p>}
      <form action={authenticate} className="mt-3 grid gap-3">
        <input type="hidden" name="locale" value={locale} />
        <label>
          {t("email")}
          <input name="email" type="email" autoComplete="email" required className={control} />
        </label>
        <label>
          {t("password")}
          <input name="password" type="password" autoComplete="current-password" minLength={10} maxLength={72} required className={control} />
        </label>
        <button name="intent" value="signin" className="rounded bg-slate-900 px-4 py-2 text-white">{t("signin")}</button>
        <button name="intent" value="signup" className="rounded border border-slate-900 px-4 py-2">{t("signup")}</button>
      </form>
    </section>
  );
}
