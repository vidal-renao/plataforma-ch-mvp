import { describe, expect, it } from "vitest";
import { buildGuidance } from "@/domain/guidance";
import { evaluateAlvEvidence } from "@/domain/rules/contract-gate";
import { DocumentSchema, LedgerEntrySchema, RuleConclusionSchema, type DocumentRecord } from "@/domain/schemas";
import { demo } from "@/lib/demo-data";
import { hasSupportedSignature } from "@/services/verification/file-signature";
import { sha256Hex } from "@/services/verification/sha256";
import { documentRows, ledgerRows } from "../fixtures/map";

type Status = DocumentRecord["verification_status"];

const base = documentRows.map((d) => DocumentSchema.parse(d));
const entries = ledgerRows.map((e) => LedgerEntrySchema.parse(e));
const template = base[1] as DocumentRecord;

/** Expediente completo; `levels` sobrescribe el nivel por tipo de documento. */
function dossier(all: Status, levels: Partial<Record<DocumentRecord["doc_type"], Status>> = {}): DocumentRecord[] {
  const docs = [
    ...base,
    { ...template, id: "e", doc_type: "einsatzvertrag" as const },
    { ...template, id: "a", doc_type: "arbeitgeberbescheinigung" as const },
  ];
  return docs.map((d) => ({ ...d, verification_status: levels[d.doc_type] ?? all, content_sha256: "a".repeat(64) }));
}

const evaluate = (documents: DocumentRecord[]) => evaluateAlvEvidence({ documents, entries });

describe("EARS-LEG-002 — tres niveles de evidencia", () => {
  it("document_backed: orientación condicionada, pendiente de verificación oficial", () => {
    const r = evaluate(dossier("document_backed"));
    expect(r.conclusion.status).toBe("ORIENTACION_CONDICIONADA");
    expect(r.conclusion.message_key).toBe("alv.evidence_document_backed_pending_official");
    expect(r.conclusion.evidence_status).toBe("RESPALDADO_SIN_VERIFICAR");
    expect(r.missing_documents).toEqual([]);
    expect(r.needs_proof).toEqual([]);
    RuleConclusionSchema.parse(r.conclusion);
  });

  it("self_declared: PENDIENTE_VERIFICACION y pide el adjunto", () => {
    const r = evaluate(dossier("self_declared"));
    expect(r.conclusion.status).toBe("PENDIENTE_VERIFICACION");
    expect(r.missing_documents).toEqual([]);
    expect(r.needs_proof).toEqual(["rahmenvertrag", "einsatzvertrag", "arbeitgeberbescheinigung", "lohnabrechnung"]);
  });

  it.each(["rahmenvertrag", "einsatzvertrag", "arbeitgeberbescheinigung", "lohnabrechnung"] as const)(
    "eslabón más débil: %s autodeclarado bloquea",
    (type) => {
      const r = evaluate(dossier("officially_verified", { [type]: "self_declared" }));
      expect(r.conclusion.status).toBe("PENDIENTE_VERIFICACION");
      expect(r.needs_proof).toEqual([type]);
    },
  );

  it("un solo documento respaldado sin verificar basta para condicionar", () => {
    const r = evaluate(dossier("officially_verified", { einsatzvertrag: "document_backed" }));
    expect(r.conclusion.status).toBe("ORIENTACION_CONDICIONADA");
  });

  it.each(["pending", "rejected"] as const)("%s no cuenta como documento", (status) => {
    const r = evaluate(dossier("officially_verified", { einsatzvertrag: status }));
    expect(r.missing_documents).toEqual(["einsatzvertrag"]);
    expect(r.conclusion.status).toBe("PENDIENTE_VERIFICACION");
  });

  it("todo verificado oficialmente: orientación, nunca derecho", () => {
    const r = evaluate(dossier("officially_verified"));
    expect(r.conclusion.status).toBe("ORIENTACION");
    expect(r.conclusion.message_key).toBe("alv.evidence_complete_authority_decides");
  });

  it("fuera de cobertura sigue siendo indeterminado aunque esté respaldado", () => {
    const old = { ...entries[0]!, accrual_start: "2025-03-01", accrual_end: "2025-03-20" };
    const documents = dossier("document_backed").map((d) => ({ ...d, period_start: "2025-01-01" }));
    expect(evaluateAlvEvidence({ documents, entries: [old] }).conclusion.status).toBe("INDETERMINADO");
  });
});

describe("EARS-DOC-003 — solo lo verificado oficialmente es hecho", () => {
  it("lo respaldado va a requisitos pendientes", () => {
    const g = buildGuidance({ ...demo, documents: dossier("document_backed"), entries }, "2026-03-31");
    expect(g.verified_facts).toEqual([]);
    expect(g.pending_requirements).toContain("official_verification");
  });
});

describe("EARS-DOC-001 — hash del original", () => {
  it("SHA-256 con vector conocido", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("reconoce la firma de PDF, PNG, JPEG y correo; rechaza lo demás", () => {
    const bytes = (s: string) => new TextEncoder().encode(s);
    for (const ok of [bytes("%PDF-1.7 x"), bytes("From: a@example.test"),new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), new Uint8Array([0xff, 0xd8, 0xff, 0xe0])]) {
      expect(hasSupportedSignature(ok)).toBe(true);
    }
    for (const bad of [bytes("x"), bytes(""), bytes("<html>")]) expect(hasSupportedSignature(bad)).toBe(false);
  });

  it("document_backed sin hash no valida", () => {
    expect(DocumentSchema.safeParse({ ...template, verification_status: "document_backed" }).success).toBe(false);
    expect(DocumentSchema.safeParse({ ...template, verification_status: "verified" }).success).toBe(false);
  });
});
