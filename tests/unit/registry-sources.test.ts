import { describe, expect, it } from "vitest";
import { buildGuidance } from "@/domain/guidance";
import { findRuleVersion, RULE_VERSIONS, SOURCES } from "@/domain/rules/registry";
import { demo } from "@/lib/demo-data";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const ELI = {
  AVIG: "https://www.fedlex.admin.ch/eli/cc/1982/2184_2184_2184/de",
  AVIV: "https://www.fedlex.admin.ch/eli/cc/1983/1205_1205_1205/de",
  AIG: "https://www.fedlex.admin.ch/eli/cc/2007/758/de",
  UVG: "https://www.fedlex.admin.ch/eli/cc/1982/1676_1676_1676/de",
  FZA: "https://www.fedlex.admin.ch/eli/cc/2002/243/de",
};
const on = "2026-03-31";

describe("EARS-LEG-005 — fuentes oficiales ELI", () => {
  it("el catálogo usa los enlaces ELI, nunca la portada", () => {
    for (const [key, url] of Object.entries(ELI)) expect(SOURCES[key as keyof typeof SOURCES].url).toBe(url);
    for (const v of RULE_VERSIONS) {
      expect(v.source_url).toMatch(/^https:\/\/www\.fedlex\.admin\.ch\/eli\/cc\//);
      expect(v.last_consulted).toBe("2026-11-27");
    }
  });

  it("ALV cita AVIG y AVIV; tercer país cita AIG; ambas sin revisión pendiente", () => {
    expect(findRuleVersion("alv.evidence", on)?.sources.map((s) => s.url)).toEqual([ELI.AVIG, ELI.AVIV]);
    expect(findRuleVersion("permit.third_country", on)?.sources.map((s) => s.url)).toEqual([ELI.AIG]);
    expect(findRuleVersion("alv.evidence", on)?.legal_review_pending).toBe(false);
    expect(findRuleVersion("permit.third_country", on)?.legal_review_pending).toBe(false);
  });

  it("UE/AELC se apoya en el FZA, con la fuente confirmada por el propietario", () => {
    expect(findRuleVersion("permit.eu_efta", on)?.sources.map((s) => s.url)).toEqual([ELI.FZA, ELI.AIG]);
    expect(findRuleVersion("permit.eu_efta", on)?.legal_review_pending).toBe(false);
  });

  it("toda conclusión mantiene el aviso general de interpretación y cobertura 2026", () => {
    for (const c of buildGuidance(demo, on).interpretation) {
      expect(c.assumptions).toContain("assumption.coverage_window_unreviewed");
    }
    const warning = [de, en, es].map((m) => m.guidance.assumptionText.assumption_coverage_window_unreviewed);
    expect(warning[0]).toMatch(/Auslegung.*2026.*unverbindlich.*juristisch/);
    expect(warning[1]).toMatch(/interpretation.*2026.*guidance only.*legal review/i);
    expect(warning[2]).toMatch(/interpretación.*2026.*orientativas.*revisión jurídica/);
  });

  it("la capa oficial enlaza cada norma citada", () => {
    const urls = buildGuidance(demo, on).official.references.map((r) => r.source_url);
    expect(urls).toEqual([ELI.AVIG, ELI.AVIV, ELI.FZA, ELI.AIG]);
  });
});
