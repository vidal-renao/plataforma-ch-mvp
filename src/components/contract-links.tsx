"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { linkContract, unlinkContract } from "@/app/[locale]/documents/[id]/actions";
import { useHydrated } from "./use-hydrated";

export interface ContractOption {
  id: string;
  label: string;
}
export type MatchedContract = ContractOption & { origin: "manual" | "upload" | "auto" };

/** T3.1: contratos cruzados con el documento y vínculo manual con otros ya registrados. */
export function ContractLinks({
  documentId,
  matched,
  available,
  notice = false,
}: {
  documentId: string;
  matched: MatchedContract[];
  available: ContractOption[];
  /** Carta de despido: el vínculo dice qué contrato cierra, aunque ya esté cruzado solo. */
  notice?: boolean;
}) {
  const t = useTranslations("links");
  const [selected, setSelected] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, startTransition] = useTransition();
  const ready = useHydrated();
  // con cruce automático el selector manual sobra
  const automatic = !notice && matched.some((c) => c.origin === "auto");
  const run = (action: () => Promise<{ error: string }>) =>
    startTransition(async () => {
      setFailed(!!(await action()).error);
      setSelected("");
    });

  return (
    <section className="card mt-4" aria-labelledby="links-title">
      <h2 id="links-title" className="font-semibold">{t("title")}</h2>
      <p className="hint">{t(notice ? "notice_note" : "note")}</p>
      <ul className="mt-2 divide-y divide-slate-200 text-sm">
        {matched.map((c) => (
          <li key={c.id} data-testid="linked-contract" data-origin={c.origin} className="flex flex-wrap items-center gap-2 py-2">
            <span>{c.label}</span>
            <span className="badge badge-neutral">{t(`origin.${c.origin}`)}</span>
            {c.origin === "manual" && (
              <button type="button" className="btn-link" disabled={busy || !ready} onClick={() => run(() => unlinkContract(documentId, c.id))}>
                {t("unlink")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {matched.length === 0 && <p className="mt-2 text-sm">{t("none")}</p>}
      {!automatic && available.length > 0 && (
        <div className="mt-2 flex flex-wrap items-end gap-2 text-sm">
          <label className="min-w-0 flex-1">
            {t("select")}
            <select data-testid="link-select" className="control" value={selected} onChange={(e) => setSelected(e.target.value)}>
              <option value="">—</option>
              {available.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </label>
          <button type="button" data-testid="link-add" className="btn" disabled={!ready || busy || !selected} onClick={() => run(() => linkContract(documentId, selected))}>
            {t("add")}
          </button>
        </div>
      )}
      {failed && <p role="alert" className="mt-2 text-sm text-red-700">{t("failed")}</p>}
    </section>
  );
}
