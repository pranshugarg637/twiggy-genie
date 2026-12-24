import path from "node:path";
import { fileURLToPath } from "node:url";

// Node can read .env by itself. In production the variables come from the host.
try {
  process.loadEnvFile();
} catch {
  // No .env file: use the real environment.
}

const number = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && process.env[name] !== "" && process.env[name] !== undefined ? value : fallback;
};

function findRoot() {
  // server/config.ts in development, dist/server/config.js after a build.
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.basename(path.dirname(here)) === "dist" ? path.resolve(here, "../..") : path.resolve(here, "..");
}

export const config = {
  rootDir: findRoot(),
  port: number("PORT", 4000),
  isProduction: process.env.NODE_ENV === "production",
  mongoUri: process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/twiggy",
  /** Optional: overrides the database name in the URI. Tests use their own database. */
  mongoDb: process.env.MONGODB_DB || "",
  publicUrl: (process.env.PUBLIC_URL || "").replace(/\/$/, ""),

  /** Orders above this always need an extra, explicit confirmation. */
  largeOrderLimit: 2000,
  confirmationTtlMs: number("CONFIRMATION_TTL_SECONDS", 600) * 1000,

  /** Restaurants further than this from the user cannot deliver. */
  maxDeliveryKm: 25,
  /** 20 km/h door to door, a normal scooter speed in city traffic. */
  minutesPerKm: 3,

  simulator: {
    acceptAfterMs: number("SIM_ACCEPT_SECONDS", 15) * 1000,
    prepareAfterMs: number("SIM_PREPARE_SECONDS", 60) * 1000,
    /** One minute of cooking or travel takes this long in the demo. */
    msPerMinute: number("SIM_MS_PER_MINUTE", 3000),
  },

  /** How long Gemini thinks before each step: minimal, low, medium or high. */
  genieThinking: (process.env.GENIE_THINKING || "low") as "minimal" | "low" | "medium" | "high",
  /** Tried in order. The next one is used when a provider is down or out of quota. */
  genieModels: (process.env.GENIE_MODELS || "google:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
};
