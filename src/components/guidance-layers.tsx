"use client";

/** Client Component que recibe datos: ver la nota de `document-list.tsx` (React #418). */
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { Guidance } from "@/domain/guidance";
import { StatusBadge } from "./status-badge";

/** Los message_key usan "."; en los mensajes se guardan con "_" porque next-intl anida por puntos. */
const key = (value: string) => value.replaceAll(".", "_");

function Layer({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section data-testid={`layer-${id}`} className="card min-w-0 break-words">
      <h3 className="font-semibold">{title}</h3>
      <div className="mt-2 text-sm">{children}</div>
    </section>
  );
}

export function GuidanceLayers({ guidance, eventDate }: { guidance: Guidance; eventDate: string }) {
  const t = useTranslations("guidance");

  return (
    <div className="mt-8 grid grid-cols-1 gap-3">
      <h2>{t("title", { date: eventDate })}</h2>

      <Layer id="facts" title={t("facts")}>
        <ul>
          {guidance.verified_facts.map((f) => (
            <li key={f.document_id}>
              {t(`items.${f.doc_type}`)} · {f.employer_name} · {f.period_start} – {f.period_end ?? "∞"}
            </li>
          ))}
        </ul>
      </Layer>

      <Layer id="interpretation" title={t("interpretation")}>
        {guidance.interpretation.map((c) => (
          <article key={c.rule_id} className="mb-3">
            <p><StatusBadge status={c.status} label={t(`status.${c.status}`)} /></p>
            <p>{t(`messages.${key(c.message_key)}`)}</p>
            <p>
              {t("source")}: <a className="underline" href={c.source_url} rel="noreferrer" target="_blank">{c.source_url}</a>
            </p>
            <p>{t("effective", { date: c.effective_date })} · {t("consulted", { date: c.last_consulted })}</p>
            <p>{t("evidence")}: {t(`evidenceStatus.${c.evidence_status}`)}</p>
            {c.legal_review_pending && <p className="font-medium">{t("review_pending")}</p>}
            {c.employer_modalities && (
              <>
                <p>{t("modalityTitle")}:</p>
                <ul data-testid="employer-modalities" className="list-disc pl-5">
                  {c.employer_modalities.map((e) => (
                    <li key={e.employer_name}>
                      {e.employer_name}: {t(`modality.${e.modality}`)}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p>{t("assumptions")}:</p>
            <ul className="list-disc pl-5">
              {c.assumptions.map((a) => (
                <li key={a}>{a.startsWith("source:") ? a.slice("source:".length) : t(`assumptionText.${key(a)}`)}</li>
              ))}
            </ul>
          </article>
        ))}
      </Layer>

      <Layer id="pending" title={t("pending")}>
        <ul className="list-disc pl-5">
          {guidance.pending_requirements.map((p) => (
            <li key={p}>{t(`items.${key(p)}`)}</li>
          ))}
        </ul>
      </Layer>

      <Layer id="official" title={t("official")}>
        {guidance.official.resolutions.length === 0 && <p>{t("no_resolution")}</p>}
        <ul>
          {guidance.official.references.map((r) => (
            <li key={r.source_url}>
              <a className="underline" href={r.source_url} rel="noreferrer" target="_blank">{r.source_ref}</a> ·{" "}
              {t("consulted", { date: r.consulted_on })}
            </li>
          ))}
        </ul>
      </Layer>
    </div>
  );
}
