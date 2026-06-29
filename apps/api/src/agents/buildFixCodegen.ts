import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { cerebrasChat, type ChatMessage } from "../llm/cerebras.js";
import { isProtectedPatchPath } from "./codeSanitize.js";

const CODEGEN_FIX_SCHEMA = {
  type: "object",
  properties: {
    label: { type: "string" },
    patches: {
      type: "array",
      items: {
        type: "object",
        properties: {
          relativePath: { type: "string", description: "Path relative to app root, e.g. components/theme-toggle.tsx" },
          content: { type: "string", description: "Full fixed file content" },
        },
        required: ["relativePath", "content"],
        additionalProperties: false,
      },
    },
  },
  required: ["label", "patches"],
  additionalProperties: false,
} as const;

const CODEGEN_FIX_SYSTEM = `You are Monora Codegen Fix Agent. A Next.js app generated from AppModel failed \`next build\`.
Some errors are in generated page TSX (from AppModel props) but many are in shared template files under components/.

Output file patches with the COMPLETE fixed file content for each file that needs fixing.
Only patch files mentioned in the error log or clearly related (e.g. components/ui/button.tsx, components/theme-toggle.tsx, app/page.tsx).

Rules:
1. Fix TypeScript/JSX errors — valid React 19 + Next.js 15 code
2. Only patch app/ pages and app/layout.tsx — NEVER patch components/ui/ (managed by template)
3. Do not add toast, input, textarea, or other shadcn components — use button and card only
4. Button sizes allowed: default, sm, lg, icon — add icon size to button.tsx if missing: icon: "h-9 w-9" (only if error is in button.tsx from template)
5. Keep shadcn/Tailwind patterns
6. Do not patch node_modules or package.json
7. patches must be non-empty when build failed

Output JSON: { label, patches: [{ relativePath, content }] }`;

export type FilePatch = {
  relativePath: string;
  content: string;
};

export type CodegenFixResult = {
  label: string;
  patches: FilePatch[];
  latencyMs: number;
};

export function applyFilePatches(outputDir: string, patches: FilePatch[]): void {
  for (const patch of patches) {
    const safe = patch.relativePath.replace(/\.\./g, "").replace(/^\/+/, "");
    if (isProtectedPatchPath(safe)) {
      console.log(`[build-fix] skipped protected path ${safe}`);
      continue;
    }
    const fullPath = join(outputDir, safe);
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, patch.content, "utf8");
    console.log(`[build-fix] patched ${safe}`);
  }
}

/** Rule-based fixes for common known build errors (no LLM). */
export function applyKnownBuildFixes(outputDir: string, buildLog: string): boolean {
  let fixed = false;

  if (/size.*[`"']icon[`"']|not assignable.*icon|"icon".*ButtonProps/i.test(buildLog)) {
    const buttonPath = join(outputDir, "components/ui/button.tsx");
    try {
      let src = readFileSync(buttonPath, "utf8");
      if (!src.includes('icon: "h-9 w-9"') && !src.includes("icon: 'h-9 w-9'")) {
        src = src.replace(
          /lg: "h-11 rounded-md px-8",\n(\s+)\}/,
          'lg: "h-11 rounded-md px-8",\n$1  icon: "h-9 w-9",\n$1}',
        );
        writeFileSync(buttonPath, src, "utf8");
        console.log("[build-fix] known fix: added icon size to button.tsx");
        fixed = true;
      }
    } catch {
      /* file may not exist yet */
    }
  }

  return fixed;
}

export async function runBuildFixCodegenAgent(
  apiKey: string,
  outputDir: string,
  buildLog: string,
  attempt: number,
): Promise<CodegenFixResult | null> {
  const messages: ChatMessage[] = [
    { role: "system", content: CODEGEN_FIX_SYSTEM },
    {
      role: "user",
      content: `Build attempt ${attempt} failed.

Error log:
${buildLog.slice(-6000)}

Output patches JSON to fix the TypeScript/JSX errors.`,
    },
  ];

  try {
    const result = await cerebrasChat<{ label: string; patches: FilePatch[] }>({
      apiKey,
      messages,
      label: "build-fix-codegen",
      maxTokens: 8192,
      schema: { name: "CodegenFixOutput", schema: CODEGEN_FIX_SCHEMA as Record<string, unknown> },
    });

    const patches = Array.isArray(result.data.patches)
      ? result.data.patches.filter((p) => p.relativePath && p.content)
      : [];

    if (patches.length === 0) return null;

    return {
      label: result.data.label || "Codegen fix",
      patches,
      latencyMs: result.latencyMs,
    };
  } catch (err) {
    console.warn("[buildFixCodegen] failed:", err);
    return null;
  }
}
