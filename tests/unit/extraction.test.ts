import { describe, expect, it, vi } from "vitest";
import { claudeExtractor } from "@/services/extraction/claude";
import { getExtractor } from "@/services/extraction";
import { mockExtractor } from "@/services/extraction/mock";
import { ExtractedFieldSchema, ExtractionResultSchema } from "@/services/extraction/types";

const field = { field_name: "quantity", value: 120, confidence: 0.9, page: 1, bounding_box: { x: 0.1, y: 0.2, w: 0.3, h: 0.04 } };
const input = { bytes: new TextEncoder().encode("%PDF-1.4 x"), mime: "application/pdf", docType: "lohnabrechnung" } as const;

describe("EARS-DOC-002 — esquema estricto", () => {
  it("admite un campo válido", () => {
    expect(ExtractedFieldSchema.parse(field)).toEqual(field);
  });

  it.each([
    { confidence: 1.1 },
    { confidence: -0.1 },
    { page: 0 },
    { page: 1.5 },
    { field_name: "alv_entitlement" },
    { bounding_box: { x: 0.8, y: 0, w: 0.3, h: 0.1 } },
    { bounding_box: { x: 0, y: 0, w: 0, h: 0.1 } },
    { bounding_box: { x: 0, y: 0, w: 0.1, h: 0.1, z: 1 } },
    { extra: true },
  ])("rechaza %o", (over) => {
    expect(ExtractedFieldSchema.safeParse({ ...field, ...over }).success).toBe(false);
  });
});

describe("EARS-DOC-002 — proveedor simulado", () => {
  it("es determinista y cumple el esquema", async () => {
    const a = await mockExtractor.extract(input);
    expect(await mockExtractor.extract(input)).toEqual(a);
    ExtractionResultSchema.parse(a);
    expect(a.fields.map((f) => f.field_name)).toEqual(
      expect.arrayContaining(["entry_type", "accrual_start", "accrual_end", "settlement_date", "quantity", "unit"]),
    );
  });

  it("un contrato no propone apuntes", async () => {
    const r = await mockExtractor.extract({ ...input, docType: "rahmenvertrag" });
    expect(r.fields.map((f) => f.field_name)).not.toContain("quantity");
  });
});

describe("selección de proveedor", () => {
  const llm = { EXTRACTION_PROVIDER: "llm", ANTHROPIC_API_KEY: "test-key" };

  it("el simulado es el predeterminado", () => {
    expect(getExtractor({}).provider).toBe("mock");
    expect(getExtractor({ ANTHROPIC_API_KEY: "x" }).provider).toBe("mock");
  });

  it("el LLM exige aprobación explícita de Gate 1 (los datos saldrían de la UE)", () => {
    expect(() => getExtractor(llm)).toThrow(/Gate 1/);
    expect(getExtractor({ ...llm, EXTRACTION_EXTERNAL_APPROVED: "gate1" }).provider).toBe("claude");
  });

  it("sin clave o con un nombre desconocido falla, sin recurrir en silencio al simulado", () => {
    expect(() => getExtractor({ EXTRACTION_PROVIDER: "llm", EXTRACTION_EXTERNAL_APPROVED: "gate1" })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => getExtractor({ EXTRACTION_PROVIDER: "otro" })).toThrow(/unknown/);
  });
});

describe("proveedor Claude (cliente simulado, sin red)", () => {
  const reply = (text: string, stop_reason = "end_turn") => ({ stop_reason, content: [{ type: "text", text }] });
  const run = (response: unknown) => {
    const create = vi.fn().mockResolvedValue(response);
    const client = { beta: { messages: { create } } };
    return { create, result: claudeExtractor(client as never, "claude-opus-5-5").extract(input) };
  };

  it("envía el documento y valida la salida", async () => {
    const { create, result } = run(reply(JSON.stringify({ fields: [field] })));
    expect(await result).toEqual({ fields: [field] });
    const request = create.mock.calls[0]![0] as Record<string, never>;
    expect(request).toMatchObject({ model: "claude-opus-5-5", fallbacks: "default" });
    expect(JSON.stringify(request)).toContain('"media_type":"application/pdf"');
  });

  it.each([
    [reply("", "refusal"), /refus/],
    [reply('{"fields":[', "max_tokens"), /incomplete/],
    [reply("no es json"), /invalid/],
    [reply(JSON.stringify({ fields: [{ ...field, confidence: 7 }] })), /invalid/],
  ])("%#: respuesta inutilizable, sin datos inventados", async (response, message) => {
    await expect(run(response).result).rejects.toThrow(message);
  });

  it("no admite correos", async () => {
    const extractor = claudeExtractor({} as never, "claude-opus-5-5");
    await expect(extractor.extract({ ...input, mime: "message/rfc822" })).rejects.toThrow(/unsupported/);
  });
});
