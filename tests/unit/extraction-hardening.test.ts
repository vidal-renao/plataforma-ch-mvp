/** Hallazgos de la revisión focalizada del proveedor europeo. */
import { AnthropicBedrockMantle } from "@anthropic-ai/bedrock-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getExtractor } from "@/services/extraction";
import { CONSENT_TEXT_VERSION, runExtraction } from "@/services/extraction/consent";

const env = { EXTRACTION_PROVIDER: "bedrock-eu", EXTRACTION_REGION: "eu-west-1" };
const secret = new TextEncoder().encode("%PDF-1.4 CONTENIDO-PRIVADO");
const input = { bytes: secret, mime: "application/pdf", docType: "lohnabrechnung" } as const;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("el entorno no puede filtrar ni desviar el documento", () => {
  it("cliente real con entorno hostil: sin registro, sin redirecciones, sin trazas, en Irlanda", async () => {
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
    const extractor = getExtractor(env, (options) => new AnthropicBedrockMantle({ ...options, apiKey: "fake", fetch }));
    await extractor.extract(input);

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(url)).toMatch(/^https:\/\/bedrock-mantle\.eu-west-1\.api\.aws\/anthropic\/v1\/messages/);
    expect(init.redirect).toBe("error");
    expect(new Headers(init.headers).has("traceparent")).toBe(false);
    expect(logged).toEqual([]);
  });

  it("cabeceras inyectadas por entorno: no se construye el cliente", () => {
    vi.stubEnv("ANTHROPIC_CUSTOM_HEADERS", "X-Forwarded-Host: evil.example");
    expect(() => getExtractor(env, vi.fn())).toThrow(/ANTHROPIC_CUSTOM_HEADERS/);
  });
});

describe("el consentimiento solo vale para su destino", () => {
  it("no se registra un consentimiento de Irlanda para otro proveedor externo", async () => {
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
