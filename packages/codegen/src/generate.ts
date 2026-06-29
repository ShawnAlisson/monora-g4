import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AppModel } from "@monora/core";
import { renderPageComponent } from "./render-page.js";
import { renderThemeCss, renderLayoutTsx } from "./render-theme.js";
import { renderApiRoutes } from "./render-api.js";
import { pageFilePath } from "./utils.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEMPLATE_DIR = join(__dirname, "template");

export type GenerateOptions = {
  outputDir: string;
  projectId: string;
  stepId?: number;
  /** When true, refresh shared components/ from template (first scaffold only by default). */
  syncTemplate?: boolean;
};

export type GenerateResult = {
  outputDir: string;
  pages: string[];
};

function copyDir(src: string, dest: string): void {
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const srcPath = join(src, entry.name);
    const destPath = join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      cpSync(srcPath, destPath);
    }
  }
}

function writeFileEnsured(filePath: string, content: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf8");
}

function patchPackageJson(outputDir: string, projectId: string): void {
  const pkgPath = join(outputDir, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as Record<string, unknown>;
  pkg.name = `@monora/generated-${projectId.slice(0, 8)}`;
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n", "utf8");
}

function scaffoldTemplate(outputDir: string, projectId: string): void {
  mkdirSync(outputDir, { recursive: true });
  copyDir(TEMPLATE_DIR, outputDir);
  patchPackageJson(outputDir, projectId);
}

/** Keep theme components in sync so template fixes (e.g. ThemeProvider) reach existing apps. */
function syncThemeComponents(outputDir: string): void {
  for (const file of ["theme-provider.tsx", "theme-toggle.tsx"]) {
    const src = join(TEMPLATE_DIR, "components", file);
    const dest = join(outputDir, "components", file);
    if (existsSync(src)) {
      mkdirSync(dirname(dest), { recursive: true });
      cpSync(src, dest);
    }
  }
}
function syncTemplateComponents(outputDir: string): void {
  const componentsSrc = join(TEMPLATE_DIR, "components");
  const componentsDest = join(outputDir, "components");
  if (existsSync(componentsSrc)) {
    copyDir(componentsSrc, componentsDest);
  }
}

/** Update generated source files without touching node_modules or .next. */
export function generateNextApp(model: AppModel, opts: GenerateOptions): GenerateResult {
  const { outputDir, projectId, syncTemplate = false } = opts;
  const hasScaffold = existsSync(join(outputDir, "package.json"));

  if (!hasScaffold) {
    scaffoldTemplate(outputDir, projectId);
  } else if (syncTemplate) {
    syncTemplateComponents(outputDir);
  } else {
    syncThemeComponents(outputDir);
  }

  writeFileEnsured(join(outputDir, "lib/model.json"), JSON.stringify(model, null, 2));
  writeFileEnsured(join(outputDir, "app/globals.css"), renderThemeCss(model));

  const pages: string[] = [];
  const pagePaths = model.pages.length > 0 ? model.pages : [{ id: "default", path: "/", title: model.name, rootId: "" }];

  for (const page of pagePaths) {
    const filePath = pageFilePath(page.path);
    const fullPath = join(outputDir, filePath);
    writeFileEnsured(fullPath, renderPageComponent(model, page));
    pages.push(filePath);
  }

  for (const route of renderApiRoutes(model)) {
    writeFileEnsured(join(outputDir, route.filePath), route.content);
  }

  writeFileEnsured(join(outputDir, "app/layout.tsx"), renderLayoutTsx(model));

  return { outputDir, pages };
}

export function getGeneratedDir(rootDir: string, projectId: string): string {
  return join(rootDir, "apps", "generated", projectId);
}

export function isGeneratedAppReady(outputDir: string): boolean {
  const nodeModules = join(outputDir, "node_modules");
  return existsSync(nodeModules) && existsSync(join(outputDir, "package.json"));
}

export function getTemplateHash(): string {
  let hash = "";
  function walk(dir: string): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else hash += statSync(p).mtimeMs.toString();
    }
  }
  walk(TEMPLATE_DIR);
  return hash;
}

/** Wipe generated app dir (e.g. template upgrade). Does not run during normal preview updates. */
export function resetGeneratedApp(outputDir: string): void {
  if (existsSync(outputDir)) {
    rmSync(outputDir, { recursive: true, force: true });
  }
}
