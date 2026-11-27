"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { buildDossierCsv } from "@/domain/export/dossier";
import { buildGuidance } from "@/domain/guidance";
import { EMPTY_FILTERS, filterHistory } from "@/domain/ledger/filters";
import { eventDate, type Dataset } from "@/lib/data";

export function ExportForm({ data }: { data: Dataset }) {
  const t = useTranslations("export");
  const [accepted, setAccepted] = useState(false);

  function download() {
    const csv = buildDossierCsv({
      accepted,
      rows: filterHistory(data, EMPTY_FILTERS),
      pending: buildGuidance(data, eventDate(data)).pending_requirements,
      disclaimer: t("disclaimer"),
      draftLabel: t("draft_label"),
    });
    const url = URL.createObjectURL(new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "dossier-draft.csv";
    link.click();
    URL.revokeObjectURL(url);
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
    </section>
  );
}
