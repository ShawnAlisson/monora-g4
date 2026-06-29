import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createEmptyAppModel } from "@monora/core";
import { renderThemeCss } from "@monora/codegen";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEMPLATE_COMPONENTS = join(__dirname, "../../../../packages/codegen/src/template/components");

const ALLOWED_UI = new Set(["button.tsx", "card.tsx"]);

/** Theme + layout shell — code agent must not overwrite these during scaffold. */
export function isShellPatchPath(relativePath: string): boolean {
  const norm = relativePath.replace(/^\/+/, "").replace(/\\/g, "/");
  return norm === "app/globals.css" || norm === "app/layout.tsx";
}

/** Scaffold patches may only touch page routes — shell files come from the template. */
export function isScaffoldPagePatch(relativePath: string): boolean {
  const norm = relativePath.replace(/^\/+/, "").replace(/\\/g, "/");
  return norm === "app/page.tsx" || /^app\/[^/]+\/page\.tsx$/.test(norm);
}
/** Paths the code agent must never patch — template is restored after each run. */
export function isProtectedPatchPath(relativePath: string): boolean {
  if (isShellPatchPath(relativePath)) return true;
  const norm = relativePath.replace(/^\/+/, "").replace(/\\/g, "/");
  if (norm.startsWith("components/")) return true;
  if (norm === "package.json" || norm === "package-lock.json") return true;
  if (norm.startsWith("node_modules/")) return true;
  return false;
}

/** Restore shadcn/ui from template and remove LLM-added UI files (toast, input, etc.). */
export function resyncTemplateComponents(outputDir: string): void {
  const dest = join(outputDir, "components");
  if (!existsSync(TEMPLATE_COMPONENTS)) return;

  cpSync(TEMPLATE_COMPONENTS, dest, { recursive: true, force: true });

  const uiDir = join(dest, "ui");
  if (existsSync(uiDir)) {
    for (const entry of readdirSync(uiDir)) {
      if (!ALLOWED_UI.has(entry)) {
        rmSync(join(uiDir, entry), { force: true });
      }
    }
  }
}

const VALID_UI_IMPORT =
  /@\/components\/ui\/(button|card)(?:['"]|$)/;

function stripInvalidImports(src: string): string {
  const lines = src.split("\n");
  const kept: string[] = [];
  for (const line of lines) {
    if (/from\s+['"]@\/components\/ui\//.test(line) && !VALID_UI_IMPORT.test(line)) {
      continue;
    }
    if (/useToast|use-toast|\/toaster/.test(line) && /import/.test(line)) {
      continue;
    }
    kept.push(line);
  }

  let out = kept.join("\n");
  out = out.replace(/\btoast\s*\(\s*\{[\s\S]*?\}\s*\)\s*;?/g, "");
  out = out.replace(/const\s*\{\s*toast\s*\}\s*=\s*useToast\s*\(\s*\)\s*;?\n?/g, "");
  return out;
}

/** Restore globals.css if the LLM stripped @tailwind directives (breaks all Tailwind classes). */
export function ensureTailwindGlobals(outputDir: string): void {
  const globalsPath = join(outputDir, "app/globals.css");
  if (!existsSync(globalsPath)) return;
  const src = readFileSync(globalsPath, "utf8");
  if (/@tailwind\s+base/.test(src)) return;

  const stub = createEmptyAppModel("temp", "temp");
  try {
    const modelPath = join(outputDir, "lib/model.json");
    const model = JSON.parse(readFileSync(modelPath, "utf8")) as { theme?: typeof stub.theme };
    if (model.theme) stub.theme = { ...stub.theme, ...model.theme };
  } catch {
    /* use defaults */
  }

  writeFileSync(globalsPath, renderThemeCss(stub), "utf8");
  console.log("[sanitize] restored Tailwind directives in app/globals.css");
}

/** Remove imports/usages of components that don't exist in the template. */
export function sanitizeAppSources(outputDir: string): void {
  resyncTemplateComponents(outputDir);
  ensureTailwindGlobals(outputDir);

  const appDir = join(outputDir, "app");
  if (!existsSync(appDir)) return;

  function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(tsx|ts|jsx|js)$/.test(entry.name)) {
        const src = readFileSync(full, "utf8");
        const next = stripInvalidImports(src);
        if (next !== src) {
          writeFileSync(full, next, "utf8");
          console.log(`[sanitize] cleaned imports in ${full.slice(outputDir.length + 1)}`);
        }
      }
    }
  }

  walk(appDir);
}

/** Delete broken toast shadcn stubs if build failed on them. */
export function removeBrokenToastFiles(outputDir: string): boolean {
  const uiDir = join(outputDir, "components/ui");
  if (!existsSync(uiDir)) return false;

  let removed = false;
  for (const name of readdirSync(uiDir)) {
    if (/toast|toaster/i.test(name)) {
      rmSync(join(uiDir, name), { force: true });
      removed = true;
    }
  }
  if (removed) sanitizeAppSources(outputDir);
  return removed;
}

export function applyKnownSourceFixes(outputDir: string, buildLog: string): boolean {
  if (/toast|use-toast|toaster|ToastActionElement|ToastProps/i.test(buildLog)) {
    if (removeBrokenToastFiles(outputDir)) {
      console.log("[build-fix] removed broken toast components");
      return true;
    }
    sanitizeAppSources(outputDir);
    return true;
  }

  if (/Cannot find module '@\/components\/ui\//i.test(buildLog)) {
    sanitizeAppSources(outputDir);
    console.log("[build-fix] sanitized invalid ui imports");
    return true;
  }

  return false;
}
