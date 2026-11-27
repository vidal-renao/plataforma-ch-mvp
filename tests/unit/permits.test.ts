import { describe, expect, it } from "vitest";
import { evaluatePermit } from "@/domain/rules/permits";
import { PermitProfileSchema, RuleConclusionSchema, type PermitProfile } from "@/domain/schemas";
import { rav, USER_A } from "../fixtures/map";

const eu = PermitProfileSchema.parse({ id: "p1", user_id: USER_A, ...rav.user_profile });
const third: PermitProfile = {
  ...eu,
  nationality_group: "THIRD_COUNTRY",
  employer_restriction: "Temporär AG Basel",
  back_side_verified: false,
};
const on = "2026-03-15";

describe("EARS-LEG-003 — permisos L/B/C granulares", () => {
  it("dos permisos B reciben reglas distintas", () => {
    const a = evaluatePermit(eu, on);
    const b = evaluatePermit(third, on);
    expect(a.conclusion.rule_id).toBe("permit.eu_efta");
    expect(b.conclusion.rule_id).toBe("permit.third_country");
    expect(a.required_documents).toEqual([]);
    expect(b.required_documents).toContain("permit_back_side");
    expect(b.findings).toContain("permit.employer_restriction");
    expect(b.conclusion.status).toBe("PENDIENTE_VERIFICACION");
    RuleConclusionSchema.parse(a.conclusion);
    RuleConclusionSchema.parse(b.conclusion);
  });

  it("tercer país sin reverso verificado: las condiciones siguen desconocidas", () => {
    const r = evaluatePermit({ ...third, employer_restriction: null }, on);
    expect(r.findings).toContain("permit.third_country_conditions_unknown");
    expect(r.conclusion.status).toBe("PENDIENTE_VERIFICACION");
  });

  it.each(["L", "B", "C"] as const)("la letra %s sola no basta: sin datos queda pendiente", (permit_type) => {
    const r = evaluatePermit({ ...eu, permit_type, work_authorized: null, valid_until: null }, on);
    expect(r.conclusion.status).toBe("PENDIENTE_VERIFICACION");
    expect(r.findings).toEqual(expect.arrayContaining(["permit.validity_unknown", "permit.work_authorization_unknown"]));
  });

  it("detecta caducidad y cantón distinto de BS", () => {
    const r = evaluatePermit({ ...eu, valid_until: "2026-01-31", canton: "ZH" }, on);
    expect(r.findings).toEqual(expect.arrayContaining(["permit.expired", "permit.canton_out_of_scope"]));
    expect(r.conclusion.status).toBe("PENDIENTE_VERIFICACION");
  });
});
