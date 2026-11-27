/** T3.4 (EARS-LEG-003): el usuario declara su permiso; la verificación queda reservada al revisor. */
import { describe, expect, it } from "vitest";
import { evaluatePermit } from "@/domain/rules/permits";
import { parsePermit } from "@/services/review/permit";

const form = { permit_type: "B", nationality_group: "THIRD_COUNTRY", canton: " bs ", valid_until: "2027-06-30", employer_restriction: "" };

describe("parsePermit", () => {
  it("normaliza y deja nulos los opcionales vacíos", () => {
    expect(parsePermit(form)).toEqual({ ...form, canton: "BS", employer_restriction: null });
    expect(parsePermit({ ...form, valid_until: "" })?.valid_until).toBeNull();
  });

  it("nunca acepta los campos de verificación ni el dueño", () => {
    const parsed = parsePermit({ ...form, work_authorized: "true", back_side_verified: "true", user_id: "x", id: "y" })!;
    expect(Object.keys(parsed).sort()).toEqual(["canton", "employer_restriction", "nationality_group", "permit_type", "valid_until"]);
  });

  it.each([{ permit_type: "G" }, { nationality_group: "EU" }, { canton: "Basel" }, { valid_until: "30.06.2027" }])("rechaza %o", (over) => {
    expect(parsePermit({ ...form, ...over })).toBeNull();
  });

  it("lo declarado sin verificar nunca da orientación afirmativa", () => {
    const profile = { ...parsePermit(form)!, id: "p", user_id: "00000000-0000-4000-8000-00000000000a", work_authorized: null, back_side_verified: false };
    const result = evaluatePermit(profile, "2026-03-31");
    expect(result.conclusion.status).toBe("PENDIENTE_VERIFICACION");
    expect(result.required_documents).toContain("permit_back_side");
  });
});
