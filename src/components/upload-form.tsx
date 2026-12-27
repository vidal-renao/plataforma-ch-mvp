"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { DocumentSchema, OPEN_ENDABLE_TYPES } from "@/domain/schemas";
import { PARSE_CODES } from "./parse-codes";
import type { ExtractionResult } from "@/services/extraction/types";
import { ANALYZE_MAX_BYTES, MAX_BYTES } from "@/services/ingestion/limits";
import { sendWithProgress } from "@/services/ingestion/send-with-progress";
import { detectFileType } from "@/services/verification/file-signature";
import { sha256Hex } from "@/services/verification/sha256";
import { useHydrated } from "./use-hydrated";

const PREFILLED = [
  "doc_type",
  "employer_name",
  "employer_address",
  "target_company",
  "mission_reference",
  "period_start",
  "period_end",
] as const;

interface Progress {
  stage: "sending_to_read" | "reading" | "preparing" | "uploading" | "processing";
  /** Solo en las fases que transfieren bytes; en las demás la barra es indeterminada. */
  percent?: number;
}

export interface ContractChoice {
  id: string;
  label: string;
  target_company: string | null;
  mission_reference: string | null;
}

export function UploadForm({ contracts }: { contracts: ContractChoice[] }) {
  const t = useTranslations("documents");
  const items = useTranslations("guidance.items");
  const parse = useTranslations("parse");
  const router = useRouter();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = useHydrated();
  /** Fase visible: la lectura previa y la subida pueden solaparse, cada una tiene la suya. */
  const [reading, setReading] = useState<Progress | null>(null);
  const [sending, setSending] = useState<Progress | null>(null);
  const [docType, setDocType] = useState<string>(DocumentSchema.shape.doc_type.options[0]!);
  const [openEnded, setOpenEnded] = useState(false);
  const contract = OPEN_ENDABLE_TYPES.includes(docType);
  const indefinite = contract && openEnded;
  /** Campos que la persona ha tocado: el análisis nunca los pisa. */
  const touched = useRef(new Set<string>());
  const latest = useRef<File | null>(null);

  async function analyze(event: ChangeEvent<HTMLInputElement>) {
    const form = event.currentTarget.form!;
    const file = event.currentTarget.files?.[0] ?? null;
    latest.current = file;
    setNotice("");
    setReading(null);
    const control = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
    // lo rellenado por un archivo anterior no se arrastra al siguiente
    for (const name of PREFILLED) {
      const element = control(name);
      if (touched.current.has(name)) continue;
      element.value = element instanceof HTMLSelectElement ? element.options[0]!.value : "";
    }
    setDocType(control("doc_type").value);
    if (!touched.current.has("open_ended")) setOpenEnded(false);
    if (!file) return;
    // Gate 1: por encima del límite de Vercel no se analiza (se rellena a mano); la subida sí admite hasta 20 MB
    if (file.size > ANALYZE_MAX_BYTES) {
      setNotice(t("too_large_to_analyze"));
      return;
    }
    const body = new FormData();
    body.set("file", file);
    const show = (percent: number) => {
      if (latest.current === file) setReading(percent < 100 ? { stage: "sending_to_read", percent } : { stage: "reading" });
    };
    show(0);
    const res = await sendWithProgress("/api/documents/analyze", { method: "POST", body }, show).catch(() => null);
    if (latest.current !== file) return;
    setReading(null);
    if (!res?.ok) {
      const { error: code } = ((await res?.json().catch(() => null)) ?? {}) as { error?: string };
      if (PARSE_CODES.includes(code ?? "")) setNotice(parse(code!));
      return;
    }
    const result = (await res.json()) as ExtractionResult;
    const found: Record<string, unknown> = Object.fromEntries(result.fields.map((f) => [f.field_name, f.value]));
    found.doc_type = result.doc_type;
    let filled = 0;
    for (const name of PREFILLED) {
      if (touched.current.has(name) || !found[name]) continue;
      control(name).value = String(found[name]);
      filled += 1;
    }
    setDocType(control("doc_type").value);
    if (!touched.current.has("open_ended")) setOpenEnded(result.open_ended === true);
    if (result.warning === "no_text_layer") setNotice(t("scanned"));
    else if (filled) setNotice(t("prefilled", { lines: result.lines?.length ?? 0 }));
  }

  /**
   * Gate 1 (Vercel, cuerpo máximo 4,5 MB): el original va directo del navegador a Supabase Storage con una URL
   * firmada por el servidor, que después lo verifica (hash, tipo, tamaño) y lo registra con los metadatos.
   */
  async function upload(data: FormData): Promise<Response> {
    const file = data.get("file");
    if (!(file instanceof File) || file.size === 0) return Response.json({ error: "invalid" }, { status: 400 });
    if (file.size > MAX_BYTES) return Response.json({ error: "too_large" }, { status: 413 });
    setSending({ stage: "preparing" });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = detectFileType(bytes);
    if (!type) return Response.json({ error: "unsupported" }, { status: 415 });
    const ref = { sha256: await sha256Hex(bytes), ext: type.ext };
    const json = (body: unknown) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

    const signed = await fetch("/api/documents/sign", json(ref));
    if (!signed.ok) return signed;
    const { signedUrl } = (await signed.json()) as { signedUrl?: string };
    if (signedUrl) {
      // sin cookies ni claves: solo el token de la URL; nunca sobrescribe (lo impide la firma)
      setSending({ stage: "uploading", percent: 0 });
      const put = await sendWithProgress(signedUrl, { method: "PUT", headers: { "Content-Type": type.mime }, body: bytes }, (percent) =>
        setSending({ stage: "uploading", percent }),
      );
      if (!put.ok) return Response.json({ error: "generic" }, { status: 502 });
    }
    setSending({ stage: "processing" });
    const fields = Object.fromEntries([...data.entries()].filter(([key]) => key !== "file"));
    return fetch("/api/documents", json({ ...fields, ...ref }));
  }

  /** El contrato elegido rellena destino y referencia, sin pisar lo escrito por la persona. */
  function inherit(event: ChangeEvent<HTMLSelectElement>) {
    const chosen = contracts.find((c) => c.id === event.target.value);
    for (const name of ["target_company", "mission_reference"] as const) {
      const element = event.target.form!.elements.namedItem(name) as HTMLInputElement;
      if (!touched.current.has(name) && chosen?.[name]) element.value = chosen[name];
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    const res = await upload(new FormData(form)).catch(() => null);
    setBusy(false);
    setSending(null);
    if (!res?.ok) {
      const known = ["duplicate", "unsupported", "too_large", "invalid"];
      const body = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
      if (body?.error === "rate_limited") setError(parse("rate_limited"));
      else setError(t(`errors.${known.includes(body?.error ?? "") ? body!.error! : "generic"}`));
      return;
    }
    const { proposed, parse_error } = (await res.json()) as { proposed?: number; parse_error?: string };
    form.reset();
    setDocType(DocumentSchema.shape.doc_type.options[0]!);
    setOpenEnded(false);
    touched.current.clear();
    latest.current = null;
    setReading(null);
    setNotice(parse_error ? parse(parse_error) : proposed ? t("proposed", { count: proposed }) : "");
    router.refresh();
  }

  const touch = (event: { target: EventTarget }) => {
    const { name } = event.target as HTMLInputElement;
    if (name !== "file") touched.current.add(name);
  };

  const progress = sending ?? reading;

  return (
    <form
      method="post"
      encType="multipart/form-data"
      onSubmit={submit}
      onInput={touch}
      onChange={touch}
      className="card mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3"
    >
      <label className="sm:col-span-2 lg:col-span-3">
        {t("file")}
        <input name="file" type="file" required accept=".pdf,.png,.jpg,.jpeg,.eml" className="control" disabled={!ready || busy} onChange={analyze} />
      </label>
      {progress && (
        <div data-testid="upload-progress" className="sm:col-span-2 lg:col-span-3">
          <span aria-hidden="true">{t(`progress.${progress.stage}`, { percent: progress.percent ?? 0 })}</span>
          {/* para lectores de pantalla: solo cambia cada 25 %, no en cada evento */}
          <span role="status" className="sr-only">
            {t(`progress.${progress.stage}`, { percent: Math.floor((progress.percent ?? 0) / 25) * 25 })}
          </span>
          <progress className="mt-1 block w-full" max={100} value={progress.percent} aria-label={t("progress.label")} />
        </div>
      )}
      {notice && (
        <p role="status" data-testid="upload-notice" className="badge-info rounded-md border p-2 sm:col-span-2 lg:col-span-3">
          {notice}
        </p>
      )}
      <label>
        {t("doc_type")}
        <select name="doc_type" className="control" onChange={(e) => setDocType(e.target.value)}>
          {DocumentSchema.shape.doc_type.options.map((o) => (
            <option key={o} value={o}>{items(o)}</option>
          ))}
        </select>
      </label>
      <label>
        {t("employer")}
        <input name="employer_name" required maxLength={200} className="control" />
      </label>
      <label>
        {t("target")}
        <input name="target_company" maxLength={200} className="control" />
      </label>
      <label>
        {t("mission")}
        <input name="mission_reference" maxLength={100} className="control" />
      </label>
      <label>
        {t("address")}
        <input name="employer_address" maxLength={300} className="control" />
      </label>
      <label>
        {t("canton")}
        <input name="canton" required pattern="[A-Z]{2}" defaultValue="BS" className="control" />
      </label>
      <label>
        {t("contract")}
        <select name="contract_document_id" className="control" onChange={inherit}>
          <option value="">—</option>
          {contracts.map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </select>
      </label>
      <label>
        {t("period_start")}
        <input name="period_start" type="date" required className="control" />
      </label>
      <label>
        {t("period_end")}
        <input name="period_end" type="date" required={!indefinite} disabled={indefinite} className="control" />
      </label>
      {contract && (
        <label className="flex items-end gap-2">
          <input name="open_ended" type="checkbox" checked={openEnded} onChange={(e) => setOpenEnded(e.target.checked)} />
          <span>{t("open_ended")}</span>
        </label>
      )}
      {docType === "termination_notice" && <p className="hint sm:col-span-2 lg:col-span-3">{t("termination_dates")}</p>}
      <button disabled={busy || !ready} className="btn-primary self-end">
        {t("upload")}
      </button>
      {error && <p role="alert" className="col-span-full text-red-700">{error}</p>}
    </form>
  );
}
