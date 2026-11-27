"use client";

import { usePathname } from "next/navigation";
import { routing } from "@/i18n/routing";

export function SiteNav({ locale, links }: { locale: string; links: { path: string; label: string }[] }) {
  const pathname = usePathname();
  // ruta sin el prefijo de idioma: al cambiar de idioma se conserva la página
  const rest = pathname.split("/").slice(2).join("/");
  const section = rest.split("/")[0] ?? "";
  const tab = (active: boolean) =>
    `rounded-md px-3 py-1.5 ${active ? "bg-brand-50 font-semibold text-brand-800" : "text-slate-700 hover:bg-slate-100"}`;

  return (
    <nav className="mx-auto flex max-w-5xl flex-wrap items-center gap-1 px-4 pb-2 text-sm">
      {links.map((link) => (
        <a key={link.path} href={`/${locale}${link.path ? `/${link.path}` : ""}`} aria-current={section === link.path ? "page" : undefined} className={tab(section === link.path)}>
          {link.label}
        </a>
      ))}
      <span className="ml-auto flex gap-1">
        {routing.locales.map((l) => (
          <a key={l} href={`/${l}${rest ? `/${rest}` : ""}`} hrefLang={l} aria-current={l === locale ? "true" : undefined} className={tab(l === locale)}>
            {l.toUpperCase()}
          </a>
        ))}
      </span>
    </nav>
  );
}
