import { describe, expect, it } from "vitest";
import { buildDossierCsv } from "@/domain/export/dossier";
import { buildGuidance, GuidanceSchema } from "@/domain/guidance";
import { EMPTY_FILTERS, filterHistory } from "@/domain/ledger/filters";
import { aggregateConcepts } from "@/domain/rules/concepts";
import { demo } from "@/lib/demo-data";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const run = (over: Partial<typeof EMPTY_FILTERS>) => filterHistory(demo, { ...EMPTY_FILTERS, ...over });

describe("EARS-FLT-001 — filtros multidimensionales", () => {
  it("sin filtros muestra todo", () => {
    expect(run({})).toHaveLength(demo.entries.length);
  });

  it("combina 3+ filtros y los totales salen de las filas visibles", () => {
    const rows = run({ employer: "Temporär AG Basel", modality: "temporal", canton: "BS", from: "2026-03-01", to: "2026-03-31" });
    expect(rows.map((r) => r.id)).toEqual(["ent-001", "ent-002", "ent-003"]);
    expect(aggregateConcepts(rows).worked_hours).toBe(112);
  });

  it.each([
    [{ targetCompany: "Pharma Logistik BS" }, 3],
    [{ contractType: "unbefristet" }, 2],
    [{ modality: "indefinite" }, 2],
    [{ verification: "pending" }, 2],
    [{ verification: "officially_verified" }, 3],
    [{ verification: "self_declared" }, 0],
    [{ canton: "BL" }, 2],
    [{ permitType: "B" }, 5],
    [{ permitType: "C" }, 0],
  ] as const)("filtro %o", (over, n) => {
    expect(run(over)).toHaveLength(n);
  });
});

describe("EARS-DOC-003 — cuatro capas separadas", () => {
  const guidance = buildGuidance(demo, "2026-03-31");

  it("el esquema exige las cuatro entidades y es estricto", () => {
    GuidanceSchema.parse(guidance);
    for (const key of ["verified_facts", "interpretation", "pending_requirements", "official"] as const) {
      const partial: Record<string, unknown> = { ...guidance };
      delete partial[key];
      expect(GuidanceSchema.safeParse(partial).success).toBe(false);
    }
    expect(GuidanceSchema.safeParse({ ...guidance, summary: "mezcla" }).success).toBe(false);
  });

  it("los hechos solo salen de documentos verificados", () => {
    expect(guidance.verified_facts.map((f) => f.document_id)).not.toContain("doc-004");
  });

  it("no inventa resoluciones oficiales y lista lo pendiente", () => {
    expect(guidance.official.resolutions).toEqual([]);
    expect(guidance.official.references.length).toBeGreaterThan(0);
    expect(guidance.pending_requirements).toContain("einsatzvertrag");
  });
});

describe("EARS-SEC-001 — borrador solo con exención aceptada", () => {
  const input = { rows: run({}), pending: ["einsatzvertrag"], disclaimer: "AVISO", draftLabel: "BORRADOR" };

  it("sin aceptación no genera nada", () => {
    expect(() => buildDossierCsv({ ...input, accepted: false })).toThrow(/disclaimer/);
  });

  it("incluye aviso, borrador, pendientes y neutraliza fórmulas", () => {
    const rows = [{ ...input.rows[0]!, employer_name: '=HYPERLINK("x")' }];
    const csv = buildDossierCsv({ ...input, rows, accepted: true });
    expect(csv).toContain("AVISO");
    expect(csv).toContain("BORRADOR");
    expect(csv).toContain("einsatzvertrag");
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

describe("i18n y guardrail legal", () => {
  const keys = (o: object, prefix = ""): string[] =>
    Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [prefix + k] : keys(v as object, `${prefix}${k}.`)));

  it("DE/EN/ES tienen las mismas claves", () => {
    expect(keys(en).sort()).toEqual(keys(de).sort());
    expect(keys(es).sort()).toEqual(keys(de).sort());
  });

  it("ningún texto afirma un derecho confirmado", () => {
    const all = JSON.stringify([de, en, es]);
    expect(all).not.toMatch(/tiene[s]? derecho|derecho confirmado|you are entitled|entitlement confirmed|Sie haben Anspruch|Anspruch bestätigt/i);
  });
});
