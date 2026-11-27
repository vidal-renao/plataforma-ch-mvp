/** Hallazgos de la revisión final de seguridad (T2.10). */
import { describe, expect, it, vi } from "vitest";
import { claudeExtractor } from "@/services/extraction/claude";
import { getExtractor } from "@/services/extraction";
import { uploadDocument } from "@/services/ingestion/upload";
import { DocumentMetadataSchema } from "@/services/ingestion/metadata";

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

describe("EARS-DOC-001 — una subida fallida no borra originales ajenos a ella", () => {
  const metadata = DocumentMetadataSchema.parse({
    doc_type: "otro", employer_name: "AG", canton: "BS", period_start: "2026-03-01", period_end: "2026-03-31",
  });
  const client = (uploadError: { message: string } | null) => ({
    storage: { from: () => ({ upload: async () => ({ error: uploadError }) }) },
    from: () => ({
      select: () => ({ eq: () => ({ or: () => ({ limit: async () => ({ data: [], error: null }) }) }) }),
      insert: () => ({ select: () => ({ single: async () => ({ data: null, error: { code: "23503" } }) }) }),
    }),
  });
  const run = async (uploadError: { message: string } | null) => {
    const removeObject = vi.fn(async () => {});
    const file = new TextEncoder().encode("%PDF-1.4 x").buffer as ArrayBuffer;
    await expect(
      uploadDocument({ supabase: client(uploadError) as never, userId: "u", file, metadata, removeObject }),
    ).rejects.toThrow(/registration/);
    return removeObject;
  };

  it("si el objeto ya existía, no se elimina", async () => {
    expect(await run({ message: "The resource already exists" })).not.toHaveBeenCalled();
  });

  it("si lo creó esta petición, se limpia", async () => {
    expect(await run(null)).toHaveBeenCalledOnce();
  });
});
