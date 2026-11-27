"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { createCorrection, editEntry } from "@/app/[locale]/documents/[id]/actions";
import type { LedgerEntry } from "@/domain/schemas";

const TYPES = ["normalstunden", "krankentaggeld", "unfall_taggeld", "ferien", "lohn_basis"] as const;
const UNITS = ["hours", "days", "chf"] as const;
const DATES = ["accrual_start", "accrual_end", "settlement_date"] as const;

/** Edición de una propuesta, o corrección (Storno / Nachzahlung) de un asiento confirmado. */
export function EntryDialog({ entry, mode, onClose }: { entry: LedgerEntry; mode: "edit" | "storno"; onClose: () => void }) {
  const t = useTranslations("actions");
  const fields = useTranslations("review.fields");
  const values = useTranslations("history.values");
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [busy, startTransition] = useTransition();
  const edit = mode === "edit";
  const correction = entry.parent_entry_id !== null;

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError("");
    startTransition(async () => {
      const action = edit ? editEntry : createCorrection;
      const result = await action(entry.document_id, entry.id, data);
      if (result.error) setError(result.error);
      else onClose();
    });
  }

  const number = (value: number | null) => (value === null ? "" : String(Math.abs(value)));

  return (
    <dialog
      ref={dialog}
      data-testid="entry-dialog"
      aria-labelledby="entry-dialog-title"
      onClose={onClose}
      className="card m-auto w-[min(32rem,calc(100vw-2rem))] backdrop:bg-slate-900/50"
    >
      <h2 id="entry-dialog-title">{t(edit ? "edit_title" : "storno_title")}</h2>
      <p className="hint">
        {values(entry.entry_type)} · {entry.accrual_start} – {entry.accrual_end} · {entry.quantity} {values(entry.unit)}
      </p>
      {!edit && <p className="hint">{t("storno_note")}</p>}
      <form onSubmit={submit} className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
        {!edit && (
          <label className="sm:col-span-2">
            {t("kind")}
            <select name="kind" className="control">
              <option value="storno">{t("storno_kind")}</option>
              <option value="nachzahlung">{t("nachzahlung_kind")}</option>
            </select>
          </label>
        )}
        {edit && !correction && (
          <>
            <label>
              {fields("entry_type")}
              <select name="entry_type" defaultValue={entry.entry_type} className="control">
                {TYPES.map((o) => <option key={o} value={o}>{values(o)}</option>)}
              </select>
            </label>
            <label>
              {fields("unit")}
              <select name="unit" defaultValue={entry.unit} className="control">
                {UNITS.map((o) => <option key={o} value={o}>{values(o)}</option>)}
              </select>
            </label>
          </>
        )}
        <label>
          {fields("quantity")}
          <input name="quantity" inputMode="decimal" required defaultValue={edit ? number(entry.quantity) : ""} className="control" />
        </label>
        <label>
          {fields("amount_chf")}
          <input name="amount_chf" inputMode="decimal" defaultValue={edit ? number(entry.amount_chf) : ""} className="control" />
        </label>
        {DATES.map((name) => (
          <label key={name}>
            {fields(name)}
            <input name={name} type="date" required defaultValue={!edit && name === "settlement_date" ? "" : entry[name]} className="control" />
          </label>
        ))}
        {!edit && (
          <label className="sm:col-span-2">
            {t("note")}
            <input name="note" maxLength={300} className="control" />
          </label>
        )}
        {error && <p role="alert" className="text-red-700 sm:col-span-2">{t(`errors.${error}`)}</p>}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <button type="button" className="btn" onClick={onClose}>{t("cancel")}</button>
          <button data-testid="dialog-submit" disabled={busy} className="btn-primary">{t(edit ? "save" : "create")}</button>
        </div>
      </form>
    </dialog>
  );
}
