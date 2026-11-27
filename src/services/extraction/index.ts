import Anthropic from "@anthropic-ai/sdk";
import { claudeExtractor } from "./claude";
import { mockExtractor } from "./mock";
import type { DocumentExtractor } from "./types";

type Env = Partial<Record<"EXTRACTION_PROVIDER" | "EXTRACTION_MODEL" | "EXTRACTION_EXTERNAL_APPROVED" | "ANTHROPIC_API_KEY", string>>;

/** `EXTRACTION_PROVIDER`: `mock` (predeterminado) o `llm`. Nunca hay respaldo silencioso. */
export function getExtractor(env: Env): DocumentExtractor {
  const provider = env.EXTRACTION_PROVIDER || "mock";
  if (provider === "mock") return mockExtractor;
  if (provider !== "llm") throw new Error(`unknown extraction provider: ${provider}`);
  if (env.EXTRACTION_EXTERNAL_APPROVED !== "gate1") {
    throw new Error("external extraction is blocked until Gate 1 approval");
  }
  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is required");
  return claudeExtractor(new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }), env.EXTRACTION_MODEL || "claude-opus-5-5");
}
