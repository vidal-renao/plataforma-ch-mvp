import { AnthropicBedrockMantle } from "@anthropic-ai/bedrock-sdk";
import Anthropic from "@anthropic-ai/sdk";
import { claudeExtractor } from "./claude";
import { EXTERNAL_PROVIDER, EXTERNAL_REGION } from "./consent";
import { localExtractor } from "./local-parser";
import { mockExtractor } from "./mock";
import type { DocumentExtractor } from "./types";

/**
 * El proveedor de primera parte no garantiza proceso en la UE. Se desbloquea cambiando el código
 * (revisable), no el entorno.
 */
const GATE1_EXTERNAL_EXTRACTION: boolean = false;

/**
 * Modelos cuya ficha de AWS (consultada el 2026-11-27) marca "In-Region" en bedrock-mantle para eu-west-1.
 * En mantle no hay perfiles geo ni globales. Opus 5.5 y Haiku 5.5 NO figuran.
 * https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-sonnet-5-5.html (y las
 * fichas equivalentes de cada modelo).
 */
const IN_REGION_MODELS: readonly string[] = [
  "anthropic.claude-opus-5",
  "anthropic.claude-sonnet-5-5",
  "anthropic.claude-sonnet-5",
  "anthropic.claude-opus-4-8",
  "anthropic.claude-opus-4-7",
  "anthropic.claude-haiku-4-5",
];

/** El SDK lee el entorno: sin esto, `ANTHROPIC_LOG=debug` escribiría el documento entero en los registros. */
const NO_LEAK_OPTIONS = { logLevel: "off", openTelemetry: false, fetchOptions: { redirect: "error" } } as const;

type Env = Partial<Record<"EXTRACTION_PROVIDER" | "EXTRACTION_MODEL" | "EXTRACTION_REGION" | "ANTHROPIC_API_KEY", string>>;

type BedrockOptions = { awsRegion: string; baseURL: string } & typeof NO_LEAK_OPTIONS;
type BedrockFactory = (options: BedrockOptions) => AnthropicBedrockMantle;
const defaultBedrock: BedrockFactory = (options) => new AnthropicBedrockMantle(options);

/**
 * `EXTRACTION_PROVIDER`: `local-parser` (predeterminado: gratuito, sin envíos), `mock` (tests), `bedrock-eu`
 * (Irlanda en región única, con consentimiento) o `llm` (bloqueado). Nunca hay respaldo silencioso. Las credenciales AWS salen de la cadena estándar de AWS.
 */
export function getExtractor(
  env: Env,
  createBedrock: BedrockFactory = defaultBedrock,
): DocumentExtractor {
  const provider = env.EXTRACTION_PROVIDER || "local-parser";
  if (provider === "local-parser") return localExtractor;
  if (provider === "mock") return mockExtractor;

  if (provider === EXTERNAL_PROVIDER) return bedrockEuExtractor(env, createBedrock);

  if (provider !== "llm") throw new Error(`unknown extraction provider: ${provider}`);
  if (!GATE1_EXTERNAL_EXTRACTION) throw new Error("external extraction is blocked until Gate 1 approval");
  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is required");
  return claudeExtractor(new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }), env.EXTRACTION_MODEL || "claude-opus-5-5");
}

/** Endpoint y modelo fijados a Irlanda: cualquier otra combinación falla antes de construir el cliente. */
function bedrockEuExtractor(env: Env, createBedrock: BedrockFactory): DocumentExtractor {
  if (env.EXTRACTION_REGION !== EXTERNAL_REGION) throw new Error(`extraction region must be ${EXTERNAL_REGION}`);
  const model = env.EXTRACTION_MODEL || "anthropic.claude-sonnet-5-5";
  if (!IN_REGION_MODELS.includes(model)) throw new Error("extraction model has no documented in-region support");
  if (process.env.ANTHROPIC_CUSTOM_HEADERS) throw new Error("ANTHROPIC_CUSTOM_HEADERS must not be set");
  // baseURL explícita: si no, ANTHROPIC_BEDROCK_MANTLE_BASE_URL tendría prioridad sobre la región
  const client = createBedrock({
    awsRegion: EXTERNAL_REGION,
    baseURL: `https://bedrock-mantle.${EXTERNAL_REGION}.api.aws/anthropic`,
    ...NO_LEAK_OPTIONS,
  });
  return claudeExtractor(client, model, "bedrock-eu");
}
