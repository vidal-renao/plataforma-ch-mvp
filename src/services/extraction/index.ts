import { AnthropicBedrockMantle } from "@anthropic-ai/bedrock-sdk";
import Anthropic from "@anthropic-ai/sdk";
import { claudeExtractor } from "./claude";
import { EXTERNAL_PROVIDER, EXTERNAL_REGION } from "./consent";
import { mockExtractor } from "./mock";
import type { DocumentExtractor } from "./types";

/**
 * El proveedor de primera parte no garantiza proceso en la UE. Se desbloquea cambiando el código
 * (revisable), no el entorno.
 */
const GATE1_EXTERNAL_EXTRACTION: boolean = false;

type Env = Partial<Record<"EXTRACTION_PROVIDER" | "EXTRACTION_MODEL" | "EXTRACTION_REGION" | "ANTHROPIC_API_KEY", string>>;

type BedrockFactory = (options: { awsRegion: string; baseURL: string }) => AnthropicBedrockMantle;

/**
 * `EXTRACTION_PROVIDER`: `mock` (predeterminado), `bedrock-eu` (Frankfurt, con consentimiento) o `llm`
 * (bloqueado). Nunca hay respaldo silencioso. Las credenciales AWS salen de la cadena estándar de AWS.
 */
export function getExtractor(
  env: Env,
  createBedrock: BedrockFactory = (options) => new AnthropicBedrockMantle(options),
): DocumentExtractor {
  const provider = env.EXTRACTION_PROVIDER || "mock";
  if (provider === "mock") return mockExtractor;

  if (provider === EXTERNAL_PROVIDER) {
    if (env.EXTRACTION_REGION !== EXTERNAL_REGION) throw new Error(`extraction region must be ${EXTERNAL_REGION}`);
    const model = env.EXTRACTION_MODEL || "anthropic.claude-opus-5-5";
    // sin prefijos de perfil (us., global., apac.): enrutarían la inferencia a otras regiones
    if (!/^anthropic\.[a-z0-9-]+$/.test(model)) throw new Error("extraction model must be an in-region anthropic.* id");
    // baseURL explícita: si no, ANTHROPIC_BEDROCK_MANTLE_BASE_URL tendría prioridad sobre la región
    const client = createBedrock({
      awsRegion: EXTERNAL_REGION,
      baseURL: `https://bedrock-mantle.${EXTERNAL_REGION}.api.aws/anthropic`,
    });
    return claudeExtractor(client, model, "bedrock-eu");
  }

  if (provider !== "llm") throw new Error(`unknown extraction provider: ${provider}`);
  if (!GATE1_EXTERNAL_EXTRACTION) throw new Error("external extraction is blocked until Gate 1 approval");
  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is required");
  return claudeExtractor(new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }), env.EXTRACTION_MODEL || "claude-opus-5-5");
}
