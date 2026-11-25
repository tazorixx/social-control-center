import { hermesConfig, hermesFetch, readJson } from "@/lib/hermes";

export interface SynthesisResult<T> {
  data: T;
  engine: "hermes-local" | "deterministic-local";
  costUsd: 0;
}

/**
 * Zero-cost AI synthesizer:
 * 1. Uses local Hermes AI Gateway when HERMES_API_KEY is configured and reachable.
 * 2. Falls back cleanly to deterministic rule-based synthesis (₹0 cost) so research
 *    always works without paid AI subscriptions.
 */
export async function synthesizeWithZeroCostAI<T>(params: {
  systemPrompt: string;
  userPrompt: string;
  deterministicFallback: () => T;
}): Promise<SynthesisResult<T>> {
  const { apiKey } = hermesConfig();
  if (!apiKey) {
    return {
      data: params.deterministicFallback(),
      engine: "deterministic-local",
      costUsd: 0,
    };
  }

  try {
    const res = await hermesFetch("/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({
        model: process.env.HERMES_DEFAULT_MODEL || "hermes-agent",
        messages: [
          { role: "system", content: `${params.systemPrompt}\nRespond ONLY with valid JSON.` },
          { role: "user", content: params.userPrompt },
        ],
        temperature: 0.3,
        stream: false,
      }),
      signal: AbortSignal.timeout(20_000),
    });

    const payload = await readJson<any>(res);
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content === "string") {
      const cleaned = content.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      const parsed = JSON.parse(cleaned) as T;
      return {
        data: parsed,
        engine: "hermes-local",
        costUsd: 0,
      };
    }
  } catch {
    // Fall back to deterministic local synthesis without crashing
  }

  return {
    data: params.deterministicFallback(),
    engine: "deterministic-local",
    costUsd: 0,
  };
}
