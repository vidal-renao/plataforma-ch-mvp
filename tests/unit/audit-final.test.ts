/** Hallazgos de la revisión final de seguridad (T2.10). */
import { describe, expect, it, vi } from "vitest";
import { claudeExtractor } from "@/services/extraction/claude";
import { getExtractor } from "@/services/extraction";

describe("EARS-SEC-002 — ningún documento sale antes de Gate 1", () => {
  it("el proveedor LLM no se activa solo con variables de entorno", () => {
    const env = { EXTRACTION_PROVIDER: "llm", ANTHROPIC_API_KEY: "k", EXTRACTION_EXTERNAL_APPROVED: "gate1" };
    expect(() => getExtractor(env)).toThrow(/Gate 1/);
  });

  it("un certificado médico nunca se envía a un tercero", async () => {
    const create = vi.fn();
    const extractor = claudeExtractor({ beta: { messages: { create } } } as never, "claude-opus-5-5");
    await expect(extractor.extract({ bytes: new Uint8Array(), mime: "application/pdf", docType: "arztzeugnis" })).rejects.toThrow(/medical/);
    expect(create).not.toHaveBeenCalled();
  });
});

// EARS-DOC-001 (qué se borra si falla una subida): ver `direct-upload.test.ts` (subida directa, Gate 1).
