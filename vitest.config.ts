// Test-only resolution: db-table's smart-table import of `@/lib/utils` (the kit resolves it in builds).
import path from "node:path";
import { defineConfig } from "vitest/config";

const coreRepo = path.resolve(__dirname, "../../rightplace-project");

export default defineConfig({
  resolve: {
    alias: { "@/lib/utils": path.join(coreRepo, "packages/smart-table/src/lib/utils.ts") },
  },
});
