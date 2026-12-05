import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { rightplaceAppletPreset } from "@rightplace/applet-build/vite-preset";

const preset = rightplaceAppletPreset({
  entry: "src/index.ts",
});

const sharedDir = fileURLToPath(new URL("./shared", import.meta.url));
// Host adapters shared with the In-house repository (repo-split design 4.3).
const hostCompatDir = fileURLToPath(new URL("./node_modules/@rightplace/applet-host-compat/src", import.meta.url));
const dbSrc = fileURLToPath(new URL("./src", import.meta.url));
const dbCompat = `${dbSrc}/compat`;
// The rightplace-project checkout: RP_CORE_REPO, or the sibling folder.
const coreRepo = process.env.RP_CORE_REPO
  ? path.resolve(process.env.RP_CORE_REPO)
  : fileURLToPath(new URL("../../rightplace-project", import.meta.url));
const smartTableUtils = path.join(coreRepo, "packages/smart-table/src/lib/utils.ts");

const hostAlias: Record<string, string> = {
  "@/lib/utils": smartTableUtils,
  "@/components/resource/NameEnvironmentRow":  `${hostCompatDir}/forms/NameEnvironmentRow`,
  "@/components/layout/PaneFooterPortal":      `${hostCompatDir}/host-stubs/PaneFooterPortal`,
  "@/hooks/useTabParams":                      `${hostCompatDir}/compat/useTabParams`,
  "@/hooks/useViewState":                      `${hostCompatDir}/compat/useViewState`,
  "@/lib/pathUtils":                           `${hostCompatDir}/host-stubs/path-utils`,
  "@/lib/resourcePaths":                       `${hostCompatDir}/host/resourcePaths`,
  "@/lib/tauri-db-adapter":                    `${dbCompat}/tauri-db-adapter`,
  "@/stores/projectAtoms":                     `${hostCompatDir}/compat/projectAtoms`,
  "@/stores/tabAtoms":                         `${dbCompat}/tabAtoms`,
};

export default defineConfig({
  ...preset,
  resolve: {
    ...preset.resolve,
    alias: {
      ...((preset.resolve?.alias as Record<string, string> | undefined) ?? {}),
      "@rightplace/applet-host-compat": hostCompatDir,
      "@shared": sharedDir,
      ...hostAlias,
    },
  },
  build: {
    ...preset.build,
    outDir: "dist",
    emptyOutDir: true,
  },
});
