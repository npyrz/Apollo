import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["packages/*/src/**/*.test.ts"],
    // No `passWithNoTests`: a glob that stops matching should fail, not pass.
  },
});
