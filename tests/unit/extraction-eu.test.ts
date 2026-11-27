import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getExtractor } from "@/services/extraction";
import { claudeExtractor } from "@/services/extraction/claude";
import { CONSENT_TEXT_VERSION, ConsentRequiredError, runExtraction } from "@/services/extraction/consent";
import { localExtractor } from "@/services/extraction/local-parser";
import { mockExtractor } from "@/services/extraction/mock";
import type { DocumentExtractor } from "@/services/extraction/types";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const env = { EXTRACTION_PROVIDER: "bedrock-eu", EXTRACTION_REGION: "eu-west-1" };
const input = { bytes: new TextEncoder().encode("%PDF-1.4 x"), mime: "application/pdf", docType: "lohnabrechnung" } as const;
const IRELAND = "https://bedrock-mantle.eu-west-1.api.aws/anthropic";

afterEach(() => vi.unstubAllEnvs());

describe("EARS-SEC-002 — proveedor europeo", () => {
  it("fija el endpoint de Irlanda aunque el entorno apunte a otra región", () => {
    vi.stubEnv("ANTHROPIC_BEDROCK_MANTLE_BASE_URL", "https://bedrock-mantle.us-east-1.api.aws/anthropic");
    vi.stubEnv("AWS_REGION", "us-east-1");
    const create = vi.fn(() => ({}) as never);
    const extractor = getExtractor(env, create);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ awsRegion: "eu-west-1", baseURL: IRELAND }));
    expect(extractor).toMatchObject({ provider: "bedrock-eu", external: true });
  });

  it.each([undefined, "eu-central-1", "eu-west-2", "us-east-1", "eu-west-1.evil.test", "global"])("región %s rechazada", (region) => {
    expect(() => getExtractor({ ...env, EXTRACTION_REGION: region }, vi.fn())).toThrow(/region/);
  });

  it.each([
    "anthropic.claude-opus-5-5",
    "anthropic.claude-haiku-5-5",
    "claude-opus-5",
    "eu.anthropic.claude-opus-5",
    "global.anthropic.claude-opus-5",
    "us.anthropic.claude-opus-5",
  ])("modelo %s sin región única documentada en Irlanda: no se construye el cliente", (model) => {
    const create = vi.fn();
    expect(() => getExtractor({ ...env, EXTRACTION_MODEL: model }, create)).toThrow(/model/);
    expect(create).not.toHaveBeenCalled();
  });

  it("sin EXTRACTION_MODEL usa Claude Sonnet 5.5 en región única", async () => {
    const create = vi.fn().mockResolvedValue({ stop_reason: "end_turn", content: [{ type: "text", text: '{"fields":[]}' }] });
    await getExtractor(env, () => ({ messages: { create } }) as never).extract(input);
    expect(create.mock.calls[0]![0]).toMatchObject({ model: "anthropic.claude-sonnet-5-5" });
  });

  it("el ejemplo de entorno propone el mismo modelo", () => {
    expect(readFileSync(".env.example", "utf8")).toContain("EXTRACTION_MODEL=anthropic.claude-sonnet-5-5");
  });

  it.each(["anthropic.claude-opus-5", "anthropic.claude-sonnet-5-5"])("modelo %s admitido", (model) => {
    expect(() => getExtractor({ ...env, EXTRACTION_MODEL: model }, vi.fn(() => ({}) as never))).not.toThrow();
  });

  it("el proveedor de primera parte sigue bloqueado y el parser local es el predeterminado", () => {
    expect(() => getExtractor({ EXTRACTION_PROVIDER: "llm", ANTHROPIC_API_KEY: "k" })).toThrow(/Gate 1/);
    expect(getExtractor({ EXTRACTION_REGION: "eu-west-1" })).toBe(localExtractor);
  });

  it("en Bedrock no se envían betas ni modelos de respaldo, y un rechazo es un error", async () => {
    const create = vi.fn().mockResolvedValue({ stop_reason: "end_turn", content: [{ type: "text", text: '{"fields":[]}' }] });
    const client = { messages: { create } } as never;
    await claudeExtractor(client, "anthropic.claude-opus-5", "bedrock-eu").extract(input);
    const request = create.mock.calls[0]![0] as object;
    expect(request).toMatchObject({ model: "anthropic.claude-opus-5" });
    expect(request).not.toHaveProperty("betas");
    expect(request).not.toHaveProperty("fallbacks");
    create.mockResolvedValue({ stop_reason: "refusal", content: [] });
    await expect(claudeExtractor(client, "anthropic.claude-opus-5", "bedrock-eu").extract(input)).rejects.toThrow(/refused/);
  });
});

describe("consentimiento explícito antes de enviar", () => {
  const external = (extract = vi.fn().mockResolvedValue({ fields: [] })): DocumentExtractor => ({
    provider: "bedrock-eu",
    external: true,
    extract,
  });

  it.each([undefined, "", "otra-version"])("sin consentimiento vigente (%s) no se registra ni se envía", async (version) => {
    const extract = vi.fn();
    const record = vi.fn();
    await expect(runExtraction({ extractor: external(extract), consentVersion: version, recordConsent: record, input })).rejects.toThrow(
      ConsentRequiredError,
    );
    expect(record).not.toHaveBeenCalled();
    expect(extract).not.toHaveBeenCalled();
  });

  it("se registra antes de enviar; si el registro falla, no se envía", async () => {
    const order: string[] = [];
    const extract = vi.fn(async () => (order.push("send"), { fields: [] }));
    await runExtraction({
      extractor: external(extract),
      consentVersion: CONSENT_TEXT_VERSION,
      recordConsent: async () => void order.push("record"),
      input,
    });
    expect(order).toEqual(["record", "send"]);

    const blocked = vi.fn();
    await expect(
      runExtraction({
        extractor: external(blocked),
        consentVersion: CONSENT_TEXT_VERSION,
        recordConsent: async () => Promise.reject(new Error("db")),
        input,
      }),
    ).rejects.toThrow("db");
    expect(blocked).not.toHaveBeenCalled();
  });

  it("un certificado médico no se registra ni se envía aunque haya consentimiento", async () => {
    const extract = vi.fn();
    const record = vi.fn();
    await expect(
      runExtraction({
        extractor: external(extract),
        consentVersion: CONSENT_TEXT_VERSION,
        recordConsent: record,
        input: { ...input, docType: "arztzeugnis" },
      }),
    ).rejects.toThrow(/medical/);
    expect(record).not.toHaveBeenCalled();
    expect(extract).not.toHaveBeenCalled();
  });

  it("el simulado no necesita consentimiento", async () => {
    const record = vi.fn();
    await runExtraction({ extractor: mockExtractor, consentVersion: undefined, recordConsent: record, input });
    expect(record).not.toHaveBeenCalled();
  });

  it("el texto nombra destino y región en los tres idiomas", () => {
    for (const m of [de, en, es]) {
      expect(m.review.consent).toMatch(/Amazon Bedrock/);
      expect(m.review.consent).toMatch(/Ireland|Irland|Irlanda/);
      expect(m.review.consent).toMatch(/eu-west-1/);
    }
  });
});
