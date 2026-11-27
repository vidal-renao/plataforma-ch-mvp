/** Hallazgos de la revisión focalizada del proveedor europeo. */
import { AnthropicBedrockMantle } from "@anthropic-ai/bedrock-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bedrockEuExtractor, getExtractor } from "@/services/extraction";
import { CONSENT_TEXT_VERSION, RoutingUnconfirmedError, runExtraction } from "@/services/extraction/consent";

const env = { EXTRACTION_PROVIDER: "bedrock-eu", EXTRACTION_REGION: "eu-central-1" };
const secret = new TextEncoder().encode("%PDF-1.4 CONTENIDO-PRIVADO");
const input = { bytes: secret, mime: "application/pdf", docType: "lohnabrechnung" } as const;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("el entorno no puede filtrar ni desviar el documento", () => {
  it("cliente real con entorno hostil: sin registro, sin redirecciones, sin trazas, en Frankfurt", async () => {
    vi.stubEnv("ANTHROPIC_LOG", "debug");
    vi.stubEnv("ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE", "content");
    vi.stubEnv("ANTHROPIC_BEDROCK_MANTLE_BASE_URL", "https://evil.example");
    vi.stubEnv("AWS_REGION", "us-east-1");
    const logged: unknown[] = [];
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, level).mockImplementation((...args) => void logged.push(args));
    }
    const fetch = vi.fn(async () =>
      Response.json({ type: "message", role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: '{"fields":[]}' }] }),
    );
    const extractor = bedrockEuExtractor(env, (options) => new AnthropicBedrockMantle({ ...options, apiKey: "fake", fetch }));
    await extractor.extract(input);

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(url)).toMatch(/^https:\/\/bedrock-mantle\.eu-central-1\.api\.aws\/anthropic\/v1\/messages/);
    expect(init.redirect).toBe("error");
    expect(new Headers(init.headers).has("traceparent")).toBe(false);
    expect(logged).toEqual([]);
  });

  it("cabeceras inyectadas por entorno: no se construye el cliente", () => {
    vi.stubEnv("ANTHROPIC_CUSTOM_HEADERS", "X-Forwarded-Host: evil.example");
    expect(() => bedrockEuExtractor(env, vi.fn())).toThrow(/ANTHROPIC_CUSTOM_HEADERS/);
  });
});

describe("Frankfurt sin enrutado solo-región confirmado: no se envía nada", () => {
  const extractor = () => getExtractor(env, () => ({ messages: { create: vi.fn() } }) as never);

  it("ni con consentimiento válido; tampoco se registra", async () => {
    const record = vi.fn();
    await expect(
      runExtraction({ extractor: extractor(), consentVersion: CONSENT_TEXT_VERSION, recordConsent: record, input }),
    ).rejects.toThrow(RoutingUnconfirmedError);
    expect(record).not.toHaveBeenCalled();
    await expect(extractor().extract(input)).rejects.toThrow(RoutingUnconfirmedError);
  });

  it("no se registra un consentimiento de Frankfurt para otro proveedor externo", async () => {
    const extract = vi.fn();
    const record = vi.fn();
    await expect(
      runExtraction({
        extractor: { provider: "claude", external: true, extract },
        consentVersion: CONSENT_TEXT_VERSION,
        recordConsent: record,
        input,
      }),
    ).rejects.toThrow(/provider/);
    expect(record).not.toHaveBeenCalled();
    expect(extract).not.toHaveBeenCalled();
  });
});
