"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { DocumentSchema } from "@/domain/schemas";
import { useHydrated } from "./use-hydrated";

const control = "mt-1 block w-full rounded border border-slate-300 p-1";

export function UploadForm({ contracts }: { contracts: { id: string; label: string }[] }) {
  const t = useTranslations("documents");
  const items = useTranslations("guidance.items");
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = useHydrated();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    const res = await fetch("/api/documents", { method: "POST", body: new FormData(form) });
    setBusy(false);
    if (!res.ok) {
      const known = ["duplicate", "unsupported", "too_large", "invalid"];
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(t(`errors.${known.includes(body.error ?? "") ? body.error! : "generic"}`));
      return;
    }
    form.reset();
    router.refresh();
  }

  return (
    <form method="post" encType="multipart/form-data" onSubmit={submit} className="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-3">
      <label>
        {t("file")}
        <input name="file" type="file" required accept=".pdf,.png,.jpg,.jpeg,.eml" className={control} />
      </label>
      <label>
        {t("doc_type")}
        <select name="doc_type" className={control}>
          {DocumentSchema.shape.doc_type.options.map((o) => (
            <option key={o} value={o}>{items(o)}</option>
          ))}
        </select>
      </label>
      <label>
        {t("employer")}
        <input name="employer_name" required maxLength={200} className={control} />
      </label>
      <label>
        {t("target")}
        <input name="target_company" maxLength={200} className={control} />
      </label>
      <label>
        {t("mission")}
        <input name="mission_reference" maxLength={100} className={control} />
      </label>
      <label>
        {t("canton")}
        <input name="canton" required pattern="[A-Z]{2}" defaultValue="BS" className={control} />
      </label>
      <label>
        {t("contract")}
        <select name="contract_document_id" className={control}>
          <option value="">—</option>
          {contracts.map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </select>
      </label>
      <label>
        {t("period_start")}
        <input name="period_start" type="date" required className={control} />
      </label>
      <label>
        {t("period_end")}
        <input name="period_end" type="date" required className={control} />
      </label>
      <button disabled={busy || !ready} className="self-end rounded bg-slate-900 px-4 py-2 text-white disabled:opacity-40">
        {t("upload")}
      </button>
      {error && <p role="alert" className="col-span-full text-red-700">{error}</p>}
    </form>
  );
}
