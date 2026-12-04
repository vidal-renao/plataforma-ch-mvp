/** T3.10 (EARS-SEC-001, DOC-003, LEG-001): expediente maquetado y cartas rellenadas. Datos inventados. */
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildDossierModel } from "@/domain/export/model";
import type { LedgerEntry } from "@/domain/schemas";
import { demo } from "@/lib/demo-data";
import { renderDossierPdf } from "@/services/export/pdf";
import { readPdfRows } from "@/services/extraction/pdf-text";
import { parsePermit } from "@/services/review/permit";
import de from "../../messages/de.json";
import es from "../../messages/es.json";

const applicant = { applicant_name: "Muster Person", address_line: "Musterweg 1", postal_code: "4000", city: "Basel" };
const documents = demo.documents.map((d) =>
  d.id === "doc-002" ? { ...d, employer_address: "Beispielstrasse 9, 9999 Musterdorf" } : d,
);
const many: LedgerEntry[] = Array.from({ length: 70 }, (_, i) => ({
  ...demo.entries[0]!,
  id: `bulk-${String(i).padStart(3, "0")}`,
  quantity: 1,
  amount_chf: 10,
}));
const model = (over: Partial<Parameters<typeof buildDossierModel>[0]["data"]> = {}) =>
  buildDossierModel({
    accepted: true,
    data: { documents, entries: demo.entries, permit: { ...demo.permit, ...applicant }, ...over },
    onDate: "2026-03-31",
    today: "2026-11-28",
  });

/** Filas de texto por página, de arriba abajo. */
async function pages(bytes: Uint8Array): Promise<string[][]> {
  const rows = await readPdfRows(bytes);
  const count = (await PDFDocument.load(bytes)).getPageCount();
  return Array.from({ length: count }, (_, i) => rows.filter((r) => r.page === i + 1).map((r) => r.text));
}

describe("T3.10 — datos del solicitante", () => {
  it("el perfil admite datos opcionales y vacíos", () => {
    const base = { permit_type: "B", nationality_group: "EU_EFTA", canton: "BS", valid_until: "", employer_restriction: "" };
    expect(parsePermit({ ...base, ...applicant })).toMatchObject(applicant);
    expect(parsePermit({ ...base, applicant_name: "  ", city: "" })).toMatchObject({ applicant_name: null, city: null });
    expect(parsePermit(base)).not.toHaveProperty("applicant_name", null);
  });

  it("el modelo reúne solicitante, dirección del empleador y totales sin mezclar categorías", () => {
    const m = model();
    expect(m.applicant).toEqual({ name: "Muster Person", address: "Musterweg 1", postal_code: "4000", city: "Basel" });
    expect(m.letters.find((l) => l.employer_name === "Temporär AG Basel")!.employer_address).toBe("Beispielstrasse 9, 9999 Musterdorf");
    const temp = m.employers.find((e) => e.employer_name === "Temporär AG Basel")!;
    expect(temp.totals).toEqual([
      { entry_type: "krankentaggeld", unit: "hours", quantity: 40, amount_chf: 1120 },
      { entry_type: "normalstunden", unit: "hours", quantity: 112, amount_chf: 3920 },
    ]);
  });

  it("el mismo empleador escrito con otras mayúsculas es uno solo", () => {
    const other = documents.map((d) => (d.id === "doc-002" ? { ...d, employer_name: "TEMPORÄR AG BASEL" } : d));
    const entries = [...demo.entries, { ...demo.entries[0]!, id: "z", document_id: "doc-001" }];
    expect(model({ documents: other, entries }).letters).toHaveLength(2);
  });
});

// generar y releer PDF es lento con la máquina cargada
describe("T3.10 — maquetación", { timeout: 30_000 }, () => {
  it.each([["de", de, /Seite (\d+) von (\d+)/], ["es", es, /Página (\d+) de (\d+)/]] as const)(
    "numera todas las páginas en %s",
    async (_, messages, pattern) => {
      const all = await pages(await renderDossierPdf(model({ entries: [...demo.entries, ...many] }), messages));
      expect(all.length).toBeGreaterThanOrEqual(4);
      all.forEach((rows, i) => expect(pattern.exec(rows.at(-1)!)?.slice(1)).toEqual([String(i + 1), String(all.length)]));
    },
  );

  it("ninguna página termina en un título o cabecera huérfanos, y la tabla repite su cabecera", async () => {
    const orphan = [de.dossier.chronology, de.guidance.interpretation, de.guidance.pending, de.dossier.references, de.dossier.columns.accrual];
    for (const count of [0, 8, 14, 20, 26, 32, 38]) {
      const all = await pages(await renderDossierPdf(model({ entries: [...demo.entries, ...many.slice(0, count)] }), de));
      for (const rows of all) {
        const last = rows.at(-2) ?? "";
        expect(orphan.some((title) => last.startsWith(title)), `${count}: ${last}`).toBe(false);
        expect(last).not.toContain("Temporär AG Basel ·");
        const data = rows.some((r) => /^\d+ \d{2}\.\d{2}\.\d{4}/.test(r));
        if (data) expect(rows.some((r) => r.includes(de.dossier.columns.accrual))).toBe(true);
      }
    }
    // 7 lecturas reales, cada una en su propio proceso (~1 s en Windows): con carga ajena el plazo por defecto no basta
  }, 120_000);

  it("la carta va rellenada: remitente, destinatario con dirección y fecha de hoy", async () => {
    const all = await pages(await renderDossierPdf(model(), de));
    const letter = all.find((rows) => rows.includes("Beispielstrasse 9") && rows.includes("Bitte um Arbeitgeberbescheinigung"))!;
    expect(letter).toEqual(expect.arrayContaining(["Muster Person", "Musterweg 1", "4000 Basel", "Temporär AG Basel", "9999 Musterdorf", "Basel, 28.11.2026"]));
    const text = all.flat().join("\n");
    expect(text).not.toContain("[Ihr Name]");
    expect(text).not.toContain("[Ihre Adresse]");
    // el empleador sin dirección conocida conserva el hueco para completarlo
    expect(text).toContain("[Adresse des Arbeitgebers]");
  });

  it("sin datos del solicitante quedan huecos visibles, nunca inventados", async () => {
    const text = (await pages(await renderDossierPdf(model({ permit: demo.permit }), de))).flat().join("\n");
    expect(text).toContain("[Ihr Name]");
    expect(text).toContain("[PLZ Ort]");
    expect(text).toContain("[Ort], 28.11.2026");
  });
});
