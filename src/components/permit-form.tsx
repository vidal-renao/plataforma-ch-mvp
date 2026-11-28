"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition, type FormEvent } from "react";
import { savePermit, type PermitResult } from "@/app/[locale]/profile/actions";
import type { PermitProfile } from "@/domain/schemas";
import { useHydrated } from "./use-hydrated";

export function PermitForm({ permit }: { permit: PermitProfile | null }) {
  const t = useTranslations("profile");
  const [result, setResult] = useState<PermitResult | null>(null);
  const [busy, startTransition] = useTransition();
  const ready = useHydrated();

  // sin `action` en el formulario: React 19 lo reiniciaría
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setResult(null);
    startTransition(async () => setResult(await savePermit(data)));
  }

  return (
    <section>
      <h1>{t("title")}</h1>
      <p className="hint">{t("note")}</p>
      <form method="post" onSubmit={submit} onChange={() => setResult(null)} className="card mt-3 grid gap-3 text-sm sm:grid-cols-2">
        <label>
          {t("permit_type")}
          <select name="permit_type" defaultValue={permit?.permit_type ?? "B"} className="control">
            {["L", "B", "C"].map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
        <label>
          {t("nationality")}
          <select name="nationality_group" defaultValue={permit?.nationality_group ?? "EU_EFTA"} className="control">
            <option value="EU_EFTA">{t("EU_EFTA")}</option>
            <option value="THIRD_COUNTRY">{t("THIRD_COUNTRY")}</option>
          </select>
        </label>
        <label>
          {t("canton")}
          <input name="canton" required maxLength={2} pattern="[A-Za-z]{2}" defaultValue={permit?.canton ?? "BS"} className="control" />
        </label>
        <label>
          {t("valid_until")}
          <input name="valid_until" type="date" defaultValue={permit?.valid_until ?? ""} className="control" />
        </label>
        <label className="sm:col-span-2">
          {t("restriction")}
          <input name="employer_restriction" maxLength={300} defaultValue={permit?.employer_restriction ?? ""} className="control" />
        </label>
        <fieldset className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
          <legend className="font-semibold">{t("applicant")}</legend>
          <p className="hint sm:col-span-2">{t("applicant_note")}</p>
          <label>
            {t("applicant_name")}
            <input name="applicant_name" maxLength={200} autoComplete="name" defaultValue={permit?.applicant_name ?? ""} className="control" />
          </label>
          <label>
            {t("address_line")}
            <input name="address_line" maxLength={200} autoComplete="street-address" defaultValue={permit?.address_line ?? ""} className="control" />
          </label>
          <label>
            {t("postal_code")}
            <input name="postal_code" maxLength={20} autoComplete="postal-code" defaultValue={permit?.postal_code ?? ""} className="control" />
          </label>
          <label>
            {t("city")}
            <input name="city" maxLength={100} autoComplete="address-level2" defaultValue={permit?.city ?? ""} className="control" />
          </label>
        </fieldset>
        <p className="hint sm:col-span-2">
          {t("verification", { state: t(permit?.back_side_verified ? "verified" : "unverified") })}
        </p>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button data-testid="permit-save" disabled={busy || !ready} className="btn-primary">{t("save")}</button>
          {result && !result.error && <span role="status" data-testid="permit-saved" className="badge badge-ok">{t("saved")}</span>}
          {result?.error && <span role="alert" className="text-red-700">{t(`errors.${result.error}`)}</span>}
        </div>
      </form>
    </section>
  );
}
