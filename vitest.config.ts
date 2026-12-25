// Test-only resolution: one React for the page and the linked packages it imports.
import path from "node:path";
import { defineConfig } from "vitest/config";

const coreRepo = path.resolve(__dirname, "../../rightplace-project");

export default defineConfig({
  resolve: {
    dedupe: ["react", "react-dom"],
    alias: {
      "@/lib/utils": path.join(coreRepo, "packages/smart-table/src/lib/utils.ts"),
      react: path.resolve(__dirname, "node_modules/react"),
      "react-dom": path.resolve(__dirname, "node_modules/react-dom"),
    },
  },
});
