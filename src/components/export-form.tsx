"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import { buildDossierCsv } from "@/domain/export/dossier";
import { buildGuidance } from "@/domain/guidance";
import { EMPTY_FILTERS, filterHistory } from "@/domain/ledger/filters";
import { routing } from "@/i18n/routing";
import { eventDate, type Dataset } from "@/lib/data";

const MESSAGES = { de, en, es };
const LANGUAGE_NAMES = { de: "Deutsch (DE)", en: "English (EN)", es: "Español (ES)" };

export function ExportForm({ data }: { data: Dataset }) {
  const t = useTranslations("export");
  const [accepted, setAccepted] = useState(false);
  const locale = useLocale() as keyof typeof MESSAGES;
  /** Idioma del archivo, independiente del de la interfaz. */
  const [language, setLanguage] = useState(locale);
  const [failed, setFailed] = useState(false);

  function save(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function downloadPdf() {
    setFailed(false);
    const res = await fetch("/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accepted, locale: language }),
    });
    if (!res.ok) return setFailed(true);
    save(await res.blob(), "dossier-draft.pdf");
  }

  function download() {
    const csv = buildDossierCsv({
      accepted,
      rows: filterHistory(data, EMPTY_FILTERS),
      pending: buildGuidance(data, eventDate(data)).pending_requirements,
      disclaimer: MESSAGES[language].export.disclaimer,
      draftLabel: MESSAGES[language].export.draft_label,
    });
    save(new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }), "dossier-draft.csv");
  }

  return (
    <section className="card max-w-2xl">
      <h1>{t("title")}</h1>
      <p data-testid="disclaimer" className="mt-3 rounded-md border border-amber-400 bg-amber-50 p-3 text-sm">{t("disclaimer")}</p>
      <label className="mt-3 flex items-start gap-2">
        <input type="checkbox" data-testid="accept-disclaimer" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
        <span>{t("accept")}</span>
      </label>
      <label className="mt-3 block max-w-xs text-sm">
        {t("language")}
        <select data-testid="export-language" className="control" value={language} onChange={(e) => setLanguage(e.target.value as keyof typeof MESSAGES)}>
          {routing.locales.map((l) => (
            <option key={l} value={l} lang={l}>{LANGUAGE_NAMES[l]}</option>
          ))}
        </select>
      </label>
      <button
        type="button"
        data-testid="download-draft"
        disabled={!accepted}
        onClick={download}
        className="btn-primary mt-3 mr-3"
      >
        {t("download")}
      </button>
      <button
        type="button"
        data-testid="download-pdf"
        disabled={!accepted}
        onClick={downloadPdf}
        className="btn-primary mt-3"
      >
        {t("download_pdf")}
      </button>
      {failed && <p role="alert" className="mt-2 text-red-700">{t("failed")}</p>}
    </section>
  );
}
