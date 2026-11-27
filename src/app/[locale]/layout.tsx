import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { SiteNav } from "@/components/site-nav";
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
      <body className="min-h-screen">
        <NextIntlClientProvider>
          <header className="border-t-4 border-b border-t-brand-700 border-b-slate-200 bg-white">
            <div className="mx-auto flex max-w-5xl flex-wrap items-start justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                <p className="text-base font-semibold tracking-tight">{t("title")}</p>
                <p className="text-sm text-slate-600">{t("notice")}</p>
              </div>
              {data.user && (
                <form action={signOut}>
                  <input type="hidden" name="locale" value={locale} />
                  <button data-testid="sign-out" className="btn">{t("sign_out")}</button>
                </form>
              )}
            </div>
            <SiteNav
              locale={locale}
              links={[
                { path: "", label: t("nav_history") },
                { path: "documents", label: t("nav_documents") },
                { path: "export", label: t("nav_export") },
                { path: "profile", label: t("nav_profile") },
              ]}
            />
          </header>
          <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
