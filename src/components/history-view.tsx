"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { EMPTY_FILTERS, filterHistory, type HistoryFilters } from "@/domain/ledger/filters";
import { aggregateConcepts } from "@/domain/rules/concepts";
import type { Dataset } from "@/lib/data";

const unique = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => !!v))].sort();

export function HistoryView({ data }: { data: Dataset }) {
  const t = useTranslations("history");
  const [filters, setFilters] = useState<HistoryFilters>(EMPTY_FILTERS);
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
  const control = "mt-1 block w-full rounded border border-slate-300 p-1";

  return (
    <section aria-labelledby="history-title">
      <h1 id="history-title" className="text-xl font-semibold">{t("title")}</h1>

      <form className="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-3" onSubmit={(e) => e.preventDefault()}>
        {selects.map(([key, name, options, label]) => (
          <label key={key}>
            {t(`filters.${name}`)}
            <select data-testid={`filter-${name}`} className={control} value={filters[key]} onChange={set(key)}>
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
            <input type="date" data-testid={`filter-${key}`} className={control} value={filters[key]} onChange={set(key)} />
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

      <dl className="mt-4 flex flex-wrap gap-6">
        {(
          [
            ["worked", totals.worked_hours],
            ["ktg", totals.krankentaggeld.hours],
            ["uvg", totals.unfall_taggeld.hours],
          ] as const
        ).map(([key, value]) => (
          <div key={key}>
            <dt className="text-sm text-slate-600">{t(`totals.${key}`)}</dt>
            <dd data-testid={`total-${key}`} className="text-2xl font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-slate-600">{t("totals.note")}</p>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              {["employer", "type", "accrual", "settlement", "quantity", "status"].map((c) => (
                <th key={c} className="border-b p-1">{t(`columns.${c}`)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} data-testid="ledger-row" data-type={r.entry_type} data-quantity={r.quantity} data-status={r.status} data-unit={r.unit}>
                <td className="border-b p-1">{r.employer_name}</td>
                <td className="border-b p-1">
                  {t(`values.${r.entry_type}`)}
                  {r.parent_entry_id && <span className="block text-xs">{t("correction_of", { id: r.parent_entry_id })}</span>}
                </td>
                <td className="border-b p-1">{r.accrual_start} – {r.accrual_end}</td>
                <td className="border-b p-1">
                  {r.settlement_date}
                  {r.settled_outside_period && <span className="block text-xs">{t("paid_outside")}</span>}
                </td>
                <td className="border-b p-1">
                  {r.quantity} {t(`values.${r.unit}`)}
                  {r.prorated && <span className="block text-xs">{t("prorated")}</span>}
                </td>
                <td className="border-b p-1">{t(`values.${r.status}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-2 text-sm">{t("empty")}</p>}
      </div>
    </section>
  );
}
