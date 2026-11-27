import { AnthropicBedrockMantle } from "@anthropic-ai/bedrock-sdk";
import Anthropic from "@anthropic-ai/sdk";
import { claudeExtractor } from "./claude";
import { EXTERNAL_PROVIDER, EXTERNAL_REGION, RoutingUnconfirmedError } from "./consent";
import { mockExtractor } from "./mock";
import type { DocumentExtractor } from "./types";

/**
 * El proveedor de primera parte no garantiza proceso en la UE. Se desbloquea cambiando el código
 * (revisable), no el entorno.
 */
const GATE1_EXTERNAL_EXTRACTION: boolean = false;

/**
 * Según la documentación (2026-11-27), eu-central-1 solo ofrece enrutado Global y EU, no "solo región", y no
 * dice a cuál resuelve un id `anthropic.*`. No se envía nada hasta que el propietario lo confirme con AWS.
 */
const EU_ROUTING_CONFIRMED: boolean = false;

/** El SDK lee el entorno: sin esto, `ANTHROPIC_LOG=debug` escribiría el documento entero en los registros. */
const NO_LEAK_OPTIONS = { logLevel: "off", openTelemetry: false, fetchOptions: { redirect: "error" } } as const;

type Env = Partial<Record<"EXTRACTION_PROVIDER" | "EXTRACTION_MODEL" | "EXTRACTION_REGION" | "ANTHROPIC_API_KEY", string>>;

type BedrockOptions = { awsRegion: string; baseURL: string } & typeof NO_LEAK_OPTIONS;
type BedrockFactory = (options: BedrockOptions) => AnthropicBedrockMantle;
const defaultBedrock: BedrockFactory = (options) => new AnthropicBedrockMantle(options);

/**
 * `EXTRACTION_PROVIDER`: `mock` (predeterminado), `bedrock-eu` (Frankfurt, con consentimiento) o `llm`
 * (bloqueado). Nunca hay respaldo silencioso. Las credenciales AWS salen de la cadena estándar de AWS.
 */
export function getExtractor(
  env: Env,
  createBedrock: BedrockFactory = defaultBedrock,
): DocumentExtractor {
  const provider = env.EXTRACTION_PROVIDER || "mock";
  if (provider === "mock") return mockExtractor;

  if (provider === EXTERNAL_PROVIDER) {
    const extractor = bedrockEuExtractor(env, createBedrock);
    if (EU_ROUTING_CONFIRMED) return extractor;
    return { ...extractor, blocked: true, extract: () => Promise.reject(new RoutingUnconfirmedError()) };
  }

  if (provider !== "llm") throw new Error(`unknown extraction provider: ${provider}`);
  if (!GATE1_EXTERNAL_EXTRACTION) throw new Error("external extraction is blocked until Gate 1 approval");
  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is required");
  return claudeExtractor(new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }), env.EXTRACTION_MODEL || "claude-opus-5-5");
}

/** Proveedor europeo ya preparado. Solo `getExtractor` decide si puede enviar; exportado para probarlo. */
export function bedrockEuExtractor(env: Env, createBedrock: BedrockFactory = defaultBedrock): DocumentExtractor {
  if (env.EXTRACTION_REGION !== EXTERNAL_REGION) throw new Error(`extraction region must be ${EXTERNAL_REGION}`);
  const model = env.EXTRACTION_MODEL || "anthropic.claude-opus-5-5";
  // sin prefijos de perfil de otras geografías
  if (!/^anthropic\.[a-z0-9-]+$/.test(model)) throw new Error("extraction model must be an anthropic.* id");
  if (process.env.ANTHROPIC_CUSTOM_HEADERS) throw new Error("ANTHROPIC_CUSTOM_HEADERS must not be set");
  // baseURL explícita: si no, ANTHROPIC_BEDROCK_MANTLE_BASE_URL tendría prioridad sobre la región
  const client = createBedrock({
    awsRegion: EXTERNAL_REGION,
    baseURL: `https://bedrock-mantle.${EXTERNAL_REGION}.api.aws/anthropic`,
    ...NO_LEAK_OPTIONS,
  });
  return claudeExtractor(client, model, "bedrock-eu");
}
