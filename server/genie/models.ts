import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { config } from "../config.js";
import { AppError } from "../lib/errors.js";

const PROVIDERS: Record<string, { key: () => string | undefined; open: (key: string, model: string) => LanguageModelV4 }> = {
  google: {
    key: () => process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY,
    open: (apiKey, model) => createGoogle({ apiKey })(model),
  },
  groq: { key: () => process.env.GROQ_API_KEY, open: (apiKey, model) => createGroq({ apiKey })(model) },
};

let override: LanguageModelV4 | null = null;
/** Lets tests replace the real model with a scripted one. */
export const setModelForTests = (model: LanguageModelV4 | null) => void (override = model);

export function availableModels(): string[] {
  return config.genieModels.filter((name) => PROVIDERS[name.split(":")[0]!]?.key());
}

/**
 * Tries each model in order and moves on when one fails, for example when a
 * free quota runs out. It stays on the model that worked for the rest of the
 * turn, because providers cannot continue each other's half-finished steps.
 */
export function openModel(): LanguageModelV4 {
  if (override) return override;
  const models = availableModels().map((name) => {
    const [provider = "", ...rest] = name.split(":");
    const entry = PROVIDERS[provider]!;
    return entry.open(entry.key()!, rest.join(":"));
  });
  if (models.length === 0) throw new AppError("NO_AI_KEY", "Genie has no AI key yet.", 503, "Set GOOGLE_GENERATIVE_AI_API_KEY or GROQ_API_KEY on the server.");

  let current = 0;
  const attempt = async <T>(call: (model: LanguageModelV4) => PromiseLike<T>): Promise<T> => {
    for (;;) {
      try {
        return await call(models[current]!);
      } catch (error) {
        console.warn(`Genie model ${models[current]!.modelId} failed:`, error instanceof Error ? error.message.slice(0, 200) : error);
        if (current === models.length - 1) throw error;
        current++;
      }
    }
  };

  return {
    specificationVersion: "v4",
    get provider() { return models[current]!.provider; },
    get modelId() { return models[current]!.modelId; },
    supportedUrls: {},
    doGenerate: (options) => attempt((model) => model.doGenerate(options)),
    doStream: (options) => attempt((model) => model.doStream(options)),
  };
}
