import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildDossierModel } from "@/domain/export/model";
import { demo } from "@/lib/demo-data";
import { renderDossierPdf, toRenderable } from "@/services/export/pdf";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const model = (over: Partial<typeof demo> = {}) => buildDossierModel({ accepted: true, data: { ...demo, ...over }, onDate: "2026-03-31" });

describe("EARS-SEC-001 — expediente solo tras aceptar", () => {
  it("sin aceptación no hay modelo", () => {
    expect(() => buildDossierModel({ accepted: false, data: demo, onDate: "2026-03-31" })).toThrow(/disclaimer/);
  });

  it("cronología bitemporal ordenada, sin propuestas y sin prorratear", () => {
    const m = model();
    expect(m.chronology.map((r) => r.id)).toEqual(["ent-004", "ent-001", "ent-003", "ent-002"]);
    expect(m.excluded_proposed).toBe(1);
    expect(m.chronology[1]).toMatchObject({
      accrual_start: "2026-03-01",
      settlement_date: "2026-04-05",
      recorded_at: "2026-04-06T08:00:00Z",
      quantity: 120,
      verification_status: "officially_verified",
    });
    expect(m.chronology[2]!.parent_entry_id).toBe("ent-001");
  });

  it("incluye estado de evidencia, pendientes y citas Fedlex con fecha de consulta", () => {
    const m = model();
    expect(m.conclusions.every((c) => c.evidence_status && c.source_url.startsWith("https://www.fedlex.admin.ch/eli/"))).toBe(true);
    expect(m.pending).toContain("arbeitgeberbescheinigung");
    expect(m.references.length).toBeGreaterThan(0);
    expect(m.references.every((r) => r.consulted_on === "2026-11-27")).toBe(true);
  });

  it("una carta por empleador sin certificado que cubra su devengo", () => {
    expect(model().letters).toEqual([
      { employer_name: "Direkt Handels GmbH", from: "2026-02-02", to: "2026-02-13" },
      { employer_name: "Temporär AG Basel", from: "2026-03-01", to: "2026-03-31" },
    ]);
    const certificate = { ...demo.documents[0]!, id: "cert", doc_type: "arbeitgeberbescheinigung" as const, contract_type: null };
    expect(model({ documents: [...demo.documents, certificate] }).letters.map((l) => l.employer_name)).toEqual(["Direkt Handels GmbH"]);
  });
});

describe("EARS-SEC-001 — PDF real", () => {
  it.each([["de", de], ["en", en], ["es", es]] as const)("genera un PDF válido en %s", async (_, messages) => {
    const bytes = await renderDossierPdf(model(), messages);
    expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe("%PDF-");
    // expediente y una carta por empleador, cada una en su página
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThanOrEqual(3);
  });

  it("embebe una fuente Unicode", async () => {
    const pdf = await PDFDocument.load(await renderDossierPdf(model(), de));
    const names = pdf.context.enumerateIndirectObjects().map(([, o]) => String(o)).join(" ");
    expect(names).toContain("DejaVuSans");
    expect(names).not.toContain("Helvetica");
  });

  it("nombres sin glifo y muy largos no rompen la generación", async () => {
    const documents = demo.documents.map((d) => ({ ...d, employer_name: `Łódź 中文 ${"x".repeat(180)}` }));
    await expect(renderDossierPdf(model({ documents }), de)).resolves.toBeInstanceOf(Uint8Array);
    const latin = (c: number) => c < 0x250 || (c >= 0x2010 && c <= 0x2030);
    expect(toRenderable("Zürich Straße Señor – “ok” Łódź 中", latin)).toBe("Zürich Straße Señor – “ok” Łódź ?");
    expect(toRenderable("a\nb\tc\u0000", latin)).toBe("a b c ");
  });

  it("sin datos también genera el borrador", async () => {
    const empty = buildDossierModel({ accepted: true, data: { documents: [], entries: [], permit: null }, onDate: "2026-03-31" });
    expect(empty.letters).toEqual([]);
    await expect(renderDossierPdf(empty, es)).resolves.toBeInstanceOf(Uint8Array);
  });

  it("la carta no afirma derechos ni cita obligaciones", () => {
    for (const m of [de, en, es]) expect(JSON.stringify(m.dossier)).not.toMatch(/Anspruch auf|verpflichtet|you are entitled|obliged|tiene derecho|obligad/i);
  });
});
