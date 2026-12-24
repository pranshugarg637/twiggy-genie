import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Tests never touch real data: they use their own database on the same server.
    env: { MONGODB_DB: "twiggy_test", SIM_ACCEPT_SECONDS: "15", SIM_PREPARE_SECONDS: "60" },
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
