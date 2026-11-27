"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { confirmEntry, discardEntry, type ActionResult } from "@/app/[locale]/documents/[id]/actions";
import { EMPTY_FILTERS, filterHistory, type HistoryFilters } from "@/domain/ledger/filters";
import { aggregateConcepts } from "@/domain/rules/concepts";
import type { Dataset } from "@/lib/data";
import { EntryDialog } from "./entry-dialog";
import { StatusBadge } from "./status-badge";
import { useHydrated } from "./use-hydrated";

const unique = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => !!v))].sort();

export function HistoryView({ data }: { data: Dataset }) {
  const t = useTranslations("history");
  const actions = useTranslations("actions");
  const [filters, setFilters] = useState<HistoryFilters>(EMPTY_FILTERS);
  const [dialog, setDialog] = useState<{ id: string; mode: "edit" | "storno" } | null>(null);
  const [error, setError] = useState<ActionResult["error"]>("");
  const [busy, startTransition] = useTransition();
  const ready = useHydrated();
  const run = (action: () => Promise<ActionResult>) => startTransition(async () => setError((await action()).error));
  // el diálogo trabaja con el asiento original, no con la fila prorrateada
  const open = dialog && data.entries.find((e) => e.id === dialog.id);
  const inverted = !!filters.from && !!filters.to && filters.from > filters.to;
  const rows = inverted ? [] : filterHistory(data, filters);
  const totals = aggregateConcepts(rows);
  const set = (key: keyof HistoryFilters) => (e: { target: { value: string } }) =>
    setFilters((f) => ({ ...f, [key]: e.target.value }));

  const selects: [keyof HistoryFilters, string, string[], ((v: string) => string)?][] = [
    ["employer", "employer", unique(data.documents.map((d) => d.employer_name))],
    ["targetCompany", "target", unique(data.documents.map((d) => d.target_company))],
    ["contractType", "contract", ["rahmenvertrag", "einsatzvertrag", "unbefristet"], (v) => t(`values.${v}`)],
    ["modality", "modality", ["temporal", "indefinite"], (v) => t(`values.${v}`)],
    ["verification", "verification", ["pending", "self_declared", "document_backed", "officially_verified", "rejected"], (v) => t(`values.${v}`)],
    ["canton", "canton", unique(data.documents.map((d) => d.canton))],
    ["permitType", "permit", ["L", "B", "C"]],
  ];

  return (
    <section aria-labelledby="history-title">
      <h1 id="history-title">{t("title")}</h1>

      <form className="card mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3" onSubmit={(e) => e.preventDefault()}>
        {selects.map(([key, name, options, label]) => (
          <label key={key}>
            {t(`filters.${name}`)}
            <select data-testid={`filter-${name}`} className="control" value={filters[key]} onChange={set(key)}>
              <option value="">{t("all")}</option>
              {options.map((o) => (
                <option key={o} value={o}>{label ? label(o) : o}</option>
              ))}
            </select>
          </label>
        ))}
        {(["from", "to"] as const).map((key) => (
          <label key={key}>
            {t(`filters.${key}`)}
            <input type="date" data-testid={`filter-${key}`} className="control" value={filters[key]} onChange={set(key)} />
          </label>
        ))}
        <label className="flex items-end gap-2">
          <input
            type="checkbox"
            data-testid="filter-prorate"
            checked={filters.prorate === "1"}
            onChange={(e) => setFilters((f) => ({ ...f, prorate: e.target.checked ? "1" : "" }))}
          />
          {t("filters.prorate")}
        </label>
      </form>
      {inverted && <p role="alert" className="mt-2 text-sm text-red-700">{t("invalid_period")}</p>}
      {filters.prorate === "1" && <p className="mt-2 text-xs text-slate-600">{t("prorate_note")}</p>}

      <dl className="mt-4 grid gap-3 sm:grid-cols-3">
        {(
          [
            ["worked", totals.worked_hours],
            ["ktg", totals.krankentaggeld.hours],
            ["uvg", totals.unfall_taggeld.hours],
          ] as const
        ).map(([key, value]) => (
          <div key={key} className="card">
            <dt className="text-sm text-slate-600">{t(`totals.${key}`)}</dt>
            <dd data-testid={`total-${key}`} className="text-3xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="hint">{t("totals.note")}</p>

      {error && <p role="alert" className="mt-2 text-sm text-red-700">{actions(`errors.${error}`)}</p>}
      {open && <EntryDialog key={open.id + dialog.mode} entry={open} mode={dialog.mode} onClose={() => setDialog(null)} />}

      <div className="card mt-3 overflow-x-auto p-0">
        <table className="table w-full text-sm">
          <thead>
            <tr>
              {["employer", "type", "accrual", "settlement", "quantity", "status", "actions"].map((c) => (
                <th key={c} >{t(`columns.${c}`)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} data-testid="ledger-row" data-type={r.entry_type} data-quantity={r.quantity} data-status={r.status} data-unit={r.unit}>
                <td>{r.employer_name}</td>
                <td>
                  {t(`values.${r.entry_type}`)}
                  {r.parent_entry_id && <span className="block text-xs">{t("correction_of", { id: r.parent_entry_id })}</span>}
                </td>
                <td>{r.accrual_start} – {r.accrual_end}</td>
                <td>
                  {r.settlement_date}
                  {r.settled_outside_period && <span className="block text-xs">{t("paid_outside")}</span>}
                </td>
                <td>
                  {r.quantity} {t(`values.${r.unit}`)}
                  {r.prorated && <span className="block text-xs">{t("prorated")}</span>}
                </td>
                <td><StatusBadge status={r.status} label={t(`values.${r.status}`)} /></td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    {r.status === "proposed" && (
                      <>
                        <button type="button" data-testid="row-confirm" className="btn-small" disabled={!ready || busy} onClick={() => run(() => confirmEntry(r.document_id, r.id))}>
                          {actions("confirm")}
                        </button>
                        <button type="button" data-testid="row-edit" className="btn-small" disabled={!ready || busy} onClick={() => setDialog({ id: r.id, mode: "edit" })}>
                          {actions("edit")}
                        </button>
                        <button type="button" data-testid="row-discard" className="btn-small" disabled={!ready || busy} onClick={() => run(() => discardEntry(r.document_id, r.id))}>
                          {actions("discard")}
                        </button>
                      </>
                    )}
                    {r.status === "confirmed" && !r.parent_entry_id && (
                      <button type="button" data-testid="row-storno" className="btn-small" disabled={!ready} onClick={() => setDialog({ id: r.id, mode: "storno" })}>
                        {actions("storno")}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-2 text-sm">{t("empty")}</p>}
      </div>
    </section>
  );
}
