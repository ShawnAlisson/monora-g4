import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AppBlueprint, AppModel, LayoutIntent } from "@monora/core";
import { createEmptyAppModel } from "@monora/core";
import { applyChanges } from "@monora/gate";
import { generateNextApp, renderLayoutTsx, renderThemeCss } from "@monora/codegen";
import { blueprintToChanges, renderStandalonePageFile } from "./blueprintToChanges.js";
import type { AnalyzedPrompt } from "./promptAnalyzer.js";
import {
  listPageRoutes,
  readSiteName,
  syncNavbarLinks,
  writePageFile,
  type PageRoute,
} from "../preview/fileOps.js";

function readThemeFromDir(outputDir: string): AppModel["theme"] {
  const modelPath = join(outputDir, "lib/model.json");
  try {
    const raw = JSON.parse(readFileSync(modelPath, "utf8")) as AppModel;
    if (raw.theme) return raw.theme;
  } catch {
    /* use defaults */
  }
  return {
    primary: "#2563eb",
    font: "Inter, system-ui, sans-serif",
    radius: "12px",
  };
}

function stubModelFromRoutes(projectId: string, siteName: string, routes: PageRoute[]): AppModel {
  const model = createEmptyAppModel(projectId, siteName);
  model.pages = routes.map((r, i) => ({
    id: `page-${i + 1}`,
    path: r.path,
    title: r.title,
    rootId: `root-${i + 1}`,
  }));
  return model;
}

/** First build — write full Next.js app from blueprint (AppModel used only inside codegen). */
export function buildFullSiteFromBlueprint(
  outputDir: string,
  projectId: string,
  blueprint: AppBlueprint,
  layoutIntent: LayoutIntent,
  prompt: string,
  analyzed: AnalyzedPrompt,
): AppModel {
  const empty = createEmptyAppModel(projectId, layoutIntent.appName || analyzed.appName);
  const changes = blueprintToChanges(blueprint, empty, layoutIntent, prompt, analyzed);
  const model = applyChanges(empty, changes);
  generateNextApp(model, { outputDir, projectId, syncTemplate: true });
  return model;
}

/** Additive edit — only writes NEW page files + syncs navbar links. Existing pages untouched. */
export function buildAdditivePagesFromBlueprint(
  outputDir: string,
  projectId: string,
  blueprint: AppBlueprint,
  layoutIntent: LayoutIntent,
  analyzed: AnalyzedPrompt,
): AppModel {
  const siteName = readSiteName(outputDir);
  const existing = listPageRoutes(outputDir);
  const existingPaths = new Set(existing.map((r) => r.path));

  const newPages = blueprint.pages.filter((p) => !existingPaths.has(p.path));
  console.log(
    `[fileBuilder] additive edit — existing: [${[...existingPaths].join(", ")}] new: [${newPages.map((p) => p.path).join(", ")}]`,
  );

  if (newPages.length === 0) {
    throw new Error("No new pages to add — all requested paths already exist");
  }

  const theme = readThemeFromDir(outputDir);
  const safeIntent: LayoutIntent = {
    ...layoutIntent,
    appName: siteName,
  };
  const safeAnalyzed: AnalyzedPrompt = {
    ...analyzed,
    appName: siteName,
    heroHeadline: siteName,
  };

  for (const page of newPages) {
    const allPages = [
      ...existing.map((r) => ({ path: r.path, title: r.title })),
      ...newPages.map((p) => ({ path: p.path, title: p.title })),
    ];
    const tsx = renderStandalonePageFile(page, {
      siteName,
      allPages,
      layoutIntent: safeIntent,
      analyzed: safeAnalyzed,
      theme,
      domain: analyzed.domain,
    });
    writePageFile(outputDir, page.path, tsx);
  }

  const routes = listPageRoutes(outputDir);
  syncNavbarLinks(outputDir, routes);
  return stubModelFromRoutes(projectId, siteName, routes);
}

/** Restore template shell (Tailwind globals + layout) after code agent scaffold. */
export function restoreScaffoldShell(
  outputDir: string,
  appName: string,
  layoutIntent?: LayoutIntent,
): void {
  const theme: AppModel["theme"] = {
    primary: layoutIntent?.colors.primary ?? "#2563eb",
    font: "Inter, system-ui, sans-serif",
    radius: "12px",
    background: layoutIntent?.colors.background,
    text: layoutIntent?.colors.text,
  };
  patchThemeInFiles(outputDir, theme);
  writeLightLayout(outputDir, appName || "Site", theme);
}

/** Force light-only layout — no ThemeProvider / system dark mode. */
export function writeLightLayout(
  outputDir: string,
  appName: string,
  theme?: Partial<AppModel["theme"]>,
): void {
  const stub = createEmptyAppModel("temp", appName || "Site");
  if (theme) stub.theme = { ...stub.theme, ...theme };
  writeFileSync(join(outputDir, "app/layout.tsx"), renderLayoutTsx(stub), "utf8");
}

/** Strip ThemeProvider/dark mode from apps the code agent may have left in place. */
export function normalizeLightShell(outputDir: string, appName?: string): void {
  const layoutPath = join(outputDir, "app/layout.tsx");
  if (!existsSync(layoutPath)) return;
  const src = readFileSync(layoutPath, "utf8");
  if (!/ThemeProvider|theme-provider|suppressHydrationWarning/.test(src)) return;
  const name = appName || readSiteName(outputDir);
  writeLightLayout(outputDir, name, readThemeFromDir(outputDir));
  console.log("[shell] normalized layout to light-only");
}

/** Theme-only patch on globals.css — no AppModel merge. */
export function patchThemeInFiles(outputDir: string, theme: Partial<AppModel["theme"]>): void {
  const current = readThemeFromDir(outputDir);
  const next = { ...current, ...theme };
  const stub = createEmptyAppModel("temp", "temp");
  stub.theme = next;
  writeFileSync(join(outputDir, "app/globals.css"), renderThemeCss(stub), "utf8");
  try {
    const modelPath = join(outputDir, "lib/model.json");
    const model = JSON.parse(readFileSync(modelPath, "utf8")) as AppModel;
    model.theme = next;
    writeFileSync(modelPath, JSON.stringify(model, null, 2), "utf8");
  } catch {
    /* optional */
  }
}

export { stubModelFromRoutes };
