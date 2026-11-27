import Anthropic from "@anthropic-ai/sdk";
import { claudeExtractor } from "./claude";
import { mockExtractor } from "./mock";
import type { DocumentExtractor } from "./types";

/**
 * Gate 1 se aprueba cambiando el código (revisable), no el entorno. Antes de ponerlo a true faltan:
 * consentimiento auditado por documento, aviso de salida de la UE, límite de frecuencia y revisión
 * de residencia de datos (también de los modelos de respaldo).
 */
const GATE1_EXTERNAL_EXTRACTION: boolean = false;

type Env = Partial<Record<"EXTRACTION_PROVIDER" | "EXTRACTION_MODEL" | "ANTHROPIC_API_KEY", string>>;

/** `EXTRACTION_PROVIDER`: `mock` (predeterminado) o `llm`. Nunca hay respaldo silencioso. */
export function getExtractor(env: Env): DocumentExtractor {
  const provider = env.EXTRACTION_PROVIDER || "mock";
  if (provider === "mock") return mockExtractor;
  if (provider !== "llm") throw new Error(`unknown extraction provider: ${provider}`);
  if (!GATE1_EXTERNAL_EXTRACTION) {
    throw new Error("external extraction is blocked until Gate 1 approval");
  }
  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is required");
  return claudeExtractor(new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }), env.EXTRACTION_MODEL || "claude-opus-5-5");
}
