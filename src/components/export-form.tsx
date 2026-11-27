"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { buildDossierCsv } from "@/domain/export/dossier";
import { buildGuidance } from "@/domain/guidance";
import { EMPTY_FILTERS, filterHistory } from "@/domain/ledger/filters";
import { eventDate, type Dataset } from "@/lib/data";

export function ExportForm({ data }: { data: Dataset }) {
  const t = useTranslations("export");
  const [accepted, setAccepted] = useState(false);
  const locale = useLocale();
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
      body: JSON.stringify({ accepted, locale }),
    });
    if (!res.ok) return setFailed(true);
    save(await res.blob(), "dossier-draft.pdf");
  }

  function download() {
    const csv = buildDossierCsv({
      accepted,
      rows: filterHistory(data, EMPTY_FILTERS),
      pending: buildGuidance(data, eventDate(data)).pending_requirements,
      disclaimer: t("disclaimer"),
      draftLabel: t("draft_label"),
    });
    save(new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }), "dossier-draft.csv");
  }

  return (
    <section>
      <h1 className="text-xl font-semibold">{t("title")}</h1>
      <p data-testid="disclaimer" className="mt-3 rounded border border-amber-500 bg-amber-50 p-3">{t("disclaimer")}</p>
      <label className="mt-3 flex items-start gap-2">
        <input type="checkbox" data-testid="accept-disclaimer" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
        <span>{t("accept")}</span>
      </label>
      <button
        type="button"
        data-testid="download-draft"
        disabled={!accepted}
        onClick={download}
        className="mt-3 rounded bg-slate-900 px-4 py-2 text-white disabled:cursor-not-allowed disabled:opacity-40"
      >
        {t("download")}
      </button>
      <button
        type="button"
        data-testid="download-pdf"
        disabled={!accepted}
        onClick={downloadPdf}
        className="mt-3 ml-3 rounded bg-slate-900 px-4 py-2 text-white disabled:cursor-not-allowed disabled:opacity-40"
      >
        {t("download_pdf")}
      </button>
      {failed && <p role="alert" className="mt-2 text-red-700">{t("failed")}</p>}
    </section>
  );
}
