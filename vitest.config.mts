import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: [
        "packages/{protocol,client,sync-engine}/**/*.ts",
        "apps/server/src/{server,session}.ts",
        "packages/storage/index.ts",
      ],
      reporter: ["text", "html", "json-summary"],
    },
  },
});
