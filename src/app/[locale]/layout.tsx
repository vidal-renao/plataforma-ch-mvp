import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { routing } from "@/i18n/routing";
import { serverClient } from "@/lib/supabase/server";
import { signOut } from "./login/actions";
import "../globals.css";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "app" });
  return { title: t("title"), icons: { icon: "data:," } };
}

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("app");
  const { data } = await (await serverClient()).auth.getUser();

  return (
    <html lang={locale}>
      <body className="bg-white text-slate-900">
        <NextIntlClientProvider>
          <header className="border-b border-slate-200 px-4 py-3">
            <p className="font-semibold">{t("title")}</p>
            <p className="text-sm text-slate-600">{t("notice")}</p>
            <nav className="mt-2 flex gap-4 text-sm underline">
              <a href={`/${locale}`}>{t("nav_history")}</a>
              <a href={`/${locale}/documents`}>{t("nav_documents")}</a>
              <a href={`/${locale}/export`}>{t("nav_export")}</a>
              {routing.locales.map((l) => (
                <a key={l} href={`/${l}`} hrefLang={l}>
                  {l.toUpperCase()}
                </a>
              ))}
            </nav>
            {data.user && (
              <form action={signOut} className="mt-2 text-sm">
                <input type="hidden" name="locale" value={locale} />
                <button data-testid="sign-out" className="underline">{t("sign_out")}</button>
              </form>
            )}
          </header>
          <main className="mx-auto max-w-5xl p-4">{children}</main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
