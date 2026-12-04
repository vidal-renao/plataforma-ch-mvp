import { describe, expect, it } from "vitest";
import { buildGuidance } from "@/domain/guidance";
import { demo } from "@/lib/demo-data";
import { loginRedirect } from "@/lib/supabase/routes";
import { supabaseConfig } from "@/lib/supabase/config";

describe("EARS-SEC-002 — rutas protegidas", () => {
  it.each(["de", "en", "es"])("sin sesión, %s redirige a su login", (l) => {
    expect(loginRedirect(`/${l}`, false)).toBe(`/${l}/login`);
    expect(loginRedirect(`/${l}/export`, false)).toBe(`/${l}/login`);
    expect(loginRedirect(`/${l}/documents/x`, false)).toBe(`/${l}/login`);
    expect(loginRedirect(`/${l}/login`, false)).toBeNull();
    expect(loginRedirect(`/${l}/export`, true)).toBeNull();
    expect(loginRedirect(`/${l}/login`, true)).toBe(`/${l}`);
  });

  it("recuperación: pedir el enlace es público; fijar la contraseña exige la sesión del enlace", () => {
    expect(loginRedirect("/es/forgot", false)).toBeNull();
    expect(loginRedirect("/es/forgot", true)).toBe("/es");
    expect(loginRedirect("/es/reset", false)).toBe("/es/login");
    expect(loginRedirect("/es/reset", true)).toBeNull();
    expect(loginRedirect("/es/forgot-x", false)).toBe("/es/login");
  });

  it("un prefijo parecido a login no es público", () => {
    expect(loginRedirect("/es/login-x", false)).toBe("/es/login");
    expect(loginRedirect("/es/export/login", false)).toBe("/es/login");
  });
});

describe("Gate 1 — solo Supabase local", () => {
  const env = (url: string, extra: Record<string, string> = {}) => ({ url, anonKey: "k", ...extra });

  it("admite local", () => {
    expect(supabaseConfig(env("http://127.0.0.1:55321")).url).toBe("http://127.0.0.1:55321");
    expect(supabaseConfig(env("http://localhost:55321")).anonKey).toBe("k");
  });

  it.each(["https://abc.supabase.co", "http://127.0.0.1.evil.test", "http://localhost@evil.test"])("rechaza %s", (url) => {
    expect(() => supabaseConfig(env(url))).toThrow(/Gate 1/);
  });

  it("sin configuración falla de forma explícita", () => {
    expect(() => supabaseConfig({ url: undefined, anonKey: undefined })).toThrow(/not configured/);
  });
});

describe("EARS-DOC-003 — cuenta sin datos", () => {
  it("sin permiso registrado no hay conclusión de permiso y queda pendiente", () => {
    const g = buildGuidance({ documents: [], entries: [], permit: null }, "2026-03-31");
    expect(g.interpretation.map((c) => c.rule_id)).toEqual(["alv.evidence"]);
    expect(g.pending_requirements).toContain("permit_profile_missing");
    expect(buildGuidance(demo, "2026-03-31").pending_requirements).not.toContain("permit_profile_missing");
  });
});
