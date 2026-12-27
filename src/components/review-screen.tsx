"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import {
  confirmAllLines,
  confirmDocumentAction,
  confirmEntry,
  discardEntry,
  saveProposal,
  type ActionResult,
} from "@/app/[locale]/documents/[id]/actions";
import { LedgerEntrySchema, type DocumentRecord, type LedgerEntry } from "@/domain/schemas";
import { CONSENT_TEXT_VERSION } from "@/services/extraction/consent";
import { planBulk } from "@/services/review/bulk";
import { amounts, formatDate, lineAmounts, orderEntries } from "@/services/review/display";
import { FIELD_NAMES, type ExtractedField, type ExtractionResult } from "@/services/extraction/types";
import { DocumentViewer } from "./document-viewer";
import { PARSE_CODES } from "./parse-codes";
import { StatusBadge } from "./status-badge";
import { useHydrated } from "./use-hydrated";

const DATES = new Set(["period_start", "period_end", "accrual_start", "accrual_end", "settlement_date"]);
const OPTIONS: Record<string, string[]> = {
  entry_type: LedgerEntrySchema.shape.entry_type.options,
  unit: ["hours", "days", "chf"],
};
const METADATA = new Set([
  "employer_name",
  "target_company",
  "employer_address",
  "mission_reference",
  "period_start",
  "period_end",
]);

export function ReviewScreen({
  document,
  entries,
  externalExtraction,
  extractionBlocked,
  autoExtract,
}: {
  document: DocumentRecord;
  entries: LedgerEntry[];
  externalExtraction: boolean;
  extractionBlocked: boolean;
  /** Solo con el parser local: nada sale del sistema. */
  autoExtract: boolean;
}) {
  const [lines, setLines] = useState<ExtractedField[][]>([]);
  const [consent, setConsent] = useState(false);
  const t = useTranslations("review");
  const values = useTranslations("history.values");
  const parse = useTranslations("parse");
  const [fields, setFields] = useState<ExtractedField[]>([]);
  const [form, setForm] = useState<Record<string, string>>({
    employer_name: document.employer_name,
    target_company: document.target_company ?? "",
    employer_address: document.employer_address ?? "",
    mission_reference: document.mission_reference ?? "",
    period_start: document.period_start,
    period_end: document.period_end ?? "",
  });
  const [active, setActive] = useState<ExtractedField | null>(null);
  /** Código del fallo de lectura, o "generic". */
  const [extractError, setExtractError] = useState("");
  const [scanned, setScanned] = useState(false);
  const [actionError, setActionError] = useState<ActionResult["error"]>("");
  const [busy, startTransition] = useTransition();
  const ready = useHydrated();
  const frozen = document.verification_status !== "pending";
  /** Con apuntes ya creados, el formulario no se precarga a la vista: repetirlo solo daría "duplicado". */
  const [manualOpen, setManualOpen] = useState(entries.length === 0);

  async function extract() {
    setExtractError("");
    const res = await fetch(`/api/documents/${document.id}/extract`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(externalExtraction && consent ? { consent: CONSENT_TEXT_VERSION } : {}),
    });
    // cada envío requiere marcar de nuevo
    setConsent(false);
    if (!res.ok) {
      const { error: code } = (await res.json().catch(() => ({}))) as { error?: string };
      return setExtractError(PARSE_CODES.includes(code ?? "") ? code! : "generic");
    }
    const result = (await res.json()) as ExtractionResult;
    setScanned(result.warning === "no_text_layer");
    setLines((result.lines ?? []).map((line) => line.fields));
    apply(result.fields);
  }

  /** Vuelca campos en el formulario. Al elegir una línea se vacía lo que esa línea no trae. */
  function apply(found: ExtractedField[], line = false) {
    setFields((current) => (line ? [...current.filter((f) => METADATA.has(f.field_name)), ...found] : found));
    setForm((current) => ({
      ...current,
      ...(line ? Object.fromEntries(FIELD_NAMES.filter((n) => !METADATA.has(n)).map((n) => [n, ""])) : {}),
      ...Object.fromEntries(
        found.filter((f) => f.value !== null && !(frozen && METADATA.has(f.field_name))).map((f) => [f.field_name, String(f.value)]),
      ),
    }));
  }

  const extractRef = useRef(extract);
  extractRef.current = extract;
  const autoDone = useRef(false);
  useEffect(() => {
    if (!autoExtract || autoDone.current) return;
    autoDone.current = true;
    void extractRef.current();
  }, [autoExtract]);

  const run = (action: () => Promise<ActionResult>) => startTransition(async () => setActionError((await action()).error));

  const detected = lines.map((line) => Object.fromEntries(line.map((f) => [f.field_name, f.value === null ? "" : String(f.value)])));
  const plan = planBulk(detected, entries);
  const pendingCount = plan.insert.length + plan.confirm.length;
  const formRef = useRef<HTMLFormElement>(null);
  const confirmAll = () => {
    const data = new FormData(formRef.current!);
    setActionError("");
    startTransition(async () => {
      const { error } = await confirmAllLines(document.id, detected, data);
      setActionError(error);
      // un dato no válido está en el formulario: hay que verlo para corregirlo
      if (error === "invalid") setManualOpen(true);
    });
  };

  // sin `action` en el formulario: React 19 lo reiniciaría y vaciaría los desplegables
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setActionError("");
    run(() => saveProposal(document.id, data));
  }

  return (
    <section>
      <h1>{t("title")}</h1>
      <p data-testid="document-status" data-status={document.verification_status} className="mt-1">
        <StatusBadge status={document.verification_status} label={values(document.verification_status)} />
      </p>
      <div className="mt-3 grid grid-cols-1 items-start gap-4 md:grid-cols-2">
        <DocumentViewer
          url={`/api/documents/${document.id}/file`}
          kind={document.source_type}
          highlight={active}
          labels={{ previous: t("previous"), next: t("next"), noPreview: t("no_preview"), failed: t("viewer_failed"), download: t("download") }}
        />
        <div className="card min-w-0">
          {externalExtraction && (
            <label className="mb-2 flex items-start gap-2 text-sm">
              <input type="checkbox" data-testid="extraction-consent" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>{t("consent")}</span>
            </label>
          )}
          <button type="button" data-testid="extract" disabled={!ready || extractionBlocked || (externalExtraction && !consent)} onClick={extract} className="btn">
            {t("extract")}
          </button>
          <p className="hint">{t(extractionBlocked ? "medical_blocked" : "proposal_notice")}</p>
          {extractError && (
            <p role="alert" className="text-red-700">{extractError === "generic" ? t("errors.extract") : parse(extractError)}</p>
          )}
          {scanned && <p role="alert" data-testid="scanned-warning" className="badge-warn mt-2 rounded-md border p-2 text-sm">{t("scanned")}</p>}

          {lines.length > 0 && (
            <div className="mt-2">
              <h2 className="text-sm font-semibold">{t("detected", { count: lines.length })}</h2>
              <ul className="divide-y divide-slate-200 text-sm">
                {lines.map((line, i) => {
                  const get = (name: string) => line.find((f) => f.field_name === name)?.value;
                  return (
                    <li key={i} data-testid="detected-line" className="flex flex-wrap items-center justify-between gap-2 py-1" onMouseEnter={() => setActive(line[0] ?? null)}>
                      <span>
                        {[
                          values(String(get("entry_type"))),
                          ...lineAmounts(get("quantity"), get("unit") as LedgerEntry["unit"], values(String(get("unit"))), get("amount_chf")),
                        ].join(" · ")}
                        {!get("settlement_date") && <span className="badge badge-warn ml-2">{t("incomplete")}</span>}
                      </span>
                      <button type="button" className="btn-small" onClick={() => { apply(line, true); setActive(line[0] ?? null); setManualOpen(true); }}>
                        {t("use_line")}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {pendingCount > 0 && !frozen && (
            // el formulario puede estar plegado: lo que se escribirá en el documento debe verse siempre
            <p data-testid="metadata-summary" className="hint mt-3">
              {t("will_save")}{" "}
              {[
                form.employer_name,
                form.target_company,
                form.employer_address,
                form.mission_reference,
                `${form.period_start ? formatDate(form.period_start) : "—"} – ${form.period_end ? formatDate(form.period_end) : "—"}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}

          {pendingCount > 0 && (
            <button type="button" data-testid="confirm-all" disabled={busy || !ready} onClick={confirmAll} className="btn-primary mt-3">
              {t("confirm_all", { count: pendingCount })}
            </button>
          )}

          <ul className="mt-4 divide-y divide-slate-200 text-sm">
            {orderEntries(entries, detected).map((e) => (
              <li key={e.id} data-testid="entry-row" data-status={e.status} className="py-2">
                {[
                  values(e.entry_type),
                  `${formatDate(e.accrual_start)} – ${formatDate(e.accrual_end)}`,
                  ...amounts(e.quantity, e.unit, values(e.unit), e.amount_chf),
                  `${t("fields.settlement_date")} ${formatDate(e.settlement_date)}`,
                ].join(" · ")}{" "}
                <StatusBadge status={e.status} label={values(e.status)} />
                {e.status === "proposed" && (
                  <span className="ml-2 inline-flex gap-3">
                    <button type="button" data-testid="confirm-entry" disabled={busy || !ready} className="btn-small" onClick={() => run(() => confirmEntry(document.id, e.id))}>
                      {t("confirm_entry")}
                    </button>
                    <button type="button" disabled={busy || !ready} className="btn-small" onClick={() => run(() => discardEntry(document.id, e.id))}>
                      {t("discard")}
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {(document.verification_status === "pending" || document.verification_status === "self_declared") && (
            <button type="button" data-testid="confirm-document" disabled={busy || !ready} onClick={() => run(() => confirmDocumentAction(document.id))} className="btn mt-3">
              {t("confirm_document")}
            </button>
          )}
          {actionError && <p role="alert" className="mt-2 text-red-700">{t(`errors.${actionError}`)}</p>}
          <details data-testid="manual-entry" open={manualOpen} onToggle={(e) => setManualOpen(e.currentTarget.open)} className="mt-4 border-t border-slate-200 pt-3">
            <summary className="cursor-pointer text-sm font-semibold">{t("manual")}</summary>
            <form ref={formRef} method="post" onSubmit={save} className="mt-2 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
              {FIELD_NAMES.map((name) => {
                const found = fields.find((f) => f.field_name === name) ?? null;
                const props = {
                  name,
                  value: form[name] ?? "",
                  // los campos deshabilitados no se envían: los metadatos congelados se reenvían como solo lectura
                  readOnly: frozen && METADATA.has(name),
                  className: "control",
                  onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [name]: e.target.value })),
                  onFocus: () => setActive(found),
                };
                return (
                  <label key={name} onMouseEnter={() => setActive(found)}>
                    {t(`fields.${name}`)}
                    {found && (
                      <span data-testid={`confidence-${name}`} className="ml-1 text-xs text-slate-500">
                        {t("confidence", { percent: Math.round(found.confidence * 100) })}
                      </span>
                    )}
                    {OPTIONS[name] ? (
                      <select {...props}>
                        <option value="">—</option>
                        {OPTIONS[name].map((o) => (
                          <option key={o} value={o}>{values(o)}</option>
                        ))}
                      </select>
                    ) : (
                      <input {...props} type={DATES.has(name) ? "date" : "text"} inputMode={name === "quantity" || name === "amount_chf" ? "decimal" : undefined} />
                    )}
                  </label>
                );
              })}
              <button data-testid="save-proposal" disabled={busy || !ready} className={`${pendingCount > 0 ? "btn" : "btn-primary"} self-end`}>
                {t("save")}
              </button>
            </form>
          </details>
        </div>
      </div>
    </section>
  );
}
