import type { LayoutIntent, PipelineEvent } from "@monora/core";
import { buildUserContent, cerebrasChat, type ChatMessage } from "../llm/cerebras.js";
import { parseColorFromPrompt } from "./promptEdits.js";
import { applyFilePatches, type FilePatch } from "./buildFixCodegen.js";
import { isProtectedPatchPath, isScaffoldPagePatch, sanitizeAppSources } from "./codeSanitize.js";
import { restoreScaffoldShell, normalizeLightShell } from "./fileBuilder.js";
import { ensureLinkedPages } from "../preview/fileOps.js";
import { gatherMemoryFileContext, indexProjectSources } from "../memory/fileContext.js";

const CODE_AGENT_SCHEMA = {
  type: "object",
  properties: {
    label: { type: "string" },
    patches: {
      type: "array",
      items: {
        type: "object",
        properties: {
          relativePath: { type: "string" },
          content: { type: "string" },
        },
        required: ["relativePath", "content"],
        additionalProperties: false,
      },
    },
  },
  required: ["label", "patches"],
  additionalProperties: false,
} as const;

const CODE_AGENT_SYSTEM = `You are Monora Code Agent — a senior Next.js 15 developer.
You edit real source files directly. There is NO fixed page template or AppModel — you have full creative freedom.

Stack: Next.js 15 App Router, React 19, Tailwind CSS, shadcn/ui (only button and card exist under components/ui/).
Use next/link for internal navigation. Valid TypeScript + JSX only.

Output JSON: { "label": "short description", "patches": [{ "relativePath": "app/page.tsx", "content": "full file..." }] }

Rules:
1. Each patch is the COMPLETE file content (not a diff)
2. Only patch files under app/ — never components/, package.json, or node_modules
3. relativePath is from project root (e.g. app/contact/page.tsx)
4. Only import @/components/ui/button and @/components/ui/card — no toast, input, textarea, or other shadcn components
5. For new pages, create app/<route>/page.tsx; update nav links in the same patch batch
6. Fulfill the user's request precisely — hero text, colors, layout, new sections, etc.
7. patches must be non-empty when the user asked for a change
8. Use bg-background / text-foreground theme tokens — never text-black or bg-white on wrappers (breaks button contrast)`;

const SCAFFOLD_CORE_SYSTEM = `You are Monora Code Agent building the CORE of a new Next.js 15 website.

Output JSON patches for ONLY app/page.tsx — the home page.

Do NOT patch app/globals.css or app/layout.tsx (Monora restores those with Tailwind).

Stack: App Router, React 19, Tailwind utility classes. Only @/components/ui/button and @/components/ui/card exist. Use next/link for nav links.
You MAY use native HTML elements (input, select, textarea, table) styled with Tailwind classes.
Valid TypeScript + JSX. No toast shadcn components.

Output: { "label": "Built …", "patches": [{ "relativePath": "app/page.tsx", "content": "full file" }] }
Single patch only. Do not create sub-routes yet — link to "#" or in-page sections if needed.`;

const SKETCH_SCAFFOLD_CORE_SYSTEM = `You are Monora Code Agent building a site from a WHITEBOARD SKETCH or wireframe.

CRITICAL: Reproduce the sketch layout — NOT a generic marketing landing page with a big hero.
Patch ONLY app/page.tsx. Do NOT patch app/globals.css or app/layout.tsx.

Layout rules for app/page.tsx:
- If hierarchy mentions sidebar: use flex with a left sidebar nav + scrollable main area
- If hierarchy mentions top header/nav bar: implement it with links matching sketch labels
- Render EVERY section from the design brief on this page (use section headings matching sketch labels)
- "table" sections → HTML table with realistic column headers from the brief
- "form" sections → labeled inputs + submit button (native elements + Tailwind classes)
- "grid" sections → card grid with sample names/data from the sketch context
- Include a simple calendar month grid if the brief mentions calendar
- Internal-tool aesthetic: compact, functional, white/light background — like the whiteboard

Stack: App Router, React 19, Tailwind utility classes. Only @/components/ui/button and @/components/ui/card from shadcn.
You MAY use lucide-react icons and native HTML form/table elements with Tailwind.
Use bg-background, text-foreground, bg-card — NEVER hardcode text-black, bg-black, or bg-white on root containers (breaks buttons).

Output: { "label": "Built …", "patches": [{ "relativePath": "app/page.tsx", "content": "full file" }] }
Single patch only.`;

const SCAFFOLD_PAGES_SYSTEM = `You are Monora Code Agent adding EXTRA PAGES to a scaffolded Next.js 15 site.
The home page (app/page.tsx) already exists. Add only additional routes the user needs.

Stack: App Router, React 19, Tailwind, shadcn/ui. Reuse the same nav/header style as the home page.
Update app/page.tsx ONLY when you also include that new page file in patches.
Every <Link href="/route"> in a patched file MUST have a matching app/.../page.tsx in the same response.

Output: { "label": "Added pages", "patches": [{ "relativePath": "app/shop/page.tsx", "content": "..." }] }
Maximum 3 extra page files. If the home page alone is enough, return patches: [].`;

const EDIT_MAX_TOKENS = 8192;
const SCAFFOLD_CORE_MAX_TOKENS = 12_288;
const SCAFFOLD_PAGES_MAX_TOKENS = 12_288;

const COLOR_EDIT_SYSTEM = `You are Monora Code Agent applying a COLOR / STYLE change to an existing Next.js site.

The user wants visible color changes. Output JSON patches for app/page.tsx (required) and optionally other app/**/*.tsx files.

Rules:
1. Fulfill the user's request — theme-wide OR specific elements (header, sidebar, buttons, background, table, etc.)
2. Replace hardcoded Tailwind grays/blues (bg-gray-50, text-gray-700, border-gray-300, bg-white) with theme tokens:
   bg-primary, text-primary, text-primary-foreground, bg-background, text-foreground, border-border, bg-accent
3. For primary/theme color changes, use bg-primary / text-primary on buttons, links, accents, and headers
4. Do NOT patch app/globals.css or app/layout.tsx — theme CSS variables are updated separately
5. Each patch is the COMPLETE file content
6. Only import @/components/ui/button and @/components/ui/card
7. patches must be non-empty`;

async function runColorEditAgent(input: CodeAgentInput): Promise<CodeAgentResult> {
  const { context: fileContext, meta } = await gatherMemoryFileContext(input.outputDir, input.prompt);
  if (meta.source === "memory") {
    console.log(
      `[memory] color edit context: ${meta.selectedFiles}/${meta.totalFiles} files, ${meta.latencyMs}ms`,
    );
  }

  const primary = parseColorFromPrompt(input.prompt);
  const colorHint = primary ? `\nTarget primary/theme color: ${primary}` : "";

  return callCodeAgent(input, {
    system: COLOR_EDIT_SYSTEM,
    userText: `Apply this color change to the live site.\n\nUser request: "${input.prompt}"${colorHint}\n\n${fileContext}\n\nMake the change VISIBLY obvious in the preview.`,
    label: "code-color-edit",
    maxTokens: EDIT_MAX_TOKENS,
  });
}

export { runColorEditAgent };

export type CodeAgentResult = {
  label: string;
  patches: FilePatch[];
  latencyMs: number;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
};

export type CodeAgentInput = {
  apiKey: string;
  prompt: string;
  outputDir: string;
  imageBase64?: string;
  designBrief?: LayoutIntent;
  scaffold?: boolean;
  /** When true, build dashboard/wireframe layout from attached sketch. */
  sketchMode?: boolean;
  architectPlan?: string;
  onEvent?: (event: PipelineEvent) => void;
};

export async function runCodeAgent(input: CodeAgentInput): Promise<CodeAgentResult> {
  input.onEvent?.({ type: "agent:start", role: "builder" });

  if (input.scaffold) {
    const result = await runScaffoldAgent(input);
    return result;
  }

  return runEditAgent(input);
}

async function callCodeAgent(
  input: CodeAgentInput,
  opts: {
    system: string;
    userText: string;
    label: string;
    maxTokens: number;
    allowEmpty?: boolean;
    scaffoldPagesOnly?: boolean;
  },
): Promise<CodeAgentResult> {
  const messages: ChatMessage[] = [
    { role: "system", content: opts.system },
    { role: "user", content: buildUserContent(opts.userText, input.imageBase64) },
  ];

  const result = await cerebrasChat<{ label: string; patches: FilePatch[] }>({
    apiKey: input.apiKey,
    messages,
    label: opts.label,
    maxTokens: opts.maxTokens,
    schema: { name: "CodeAgentOutput", schema: CODE_AGENT_SCHEMA as Record<string, unknown> },
  });

  const patches = Array.isArray(result.data.patches)
    ? result.data.patches.filter((p) => {
        if (!p.relativePath || !p.content || isProtectedPatchPath(p.relativePath)) return false;
        if (opts.scaffoldPagesOnly) return isScaffoldPagePatch(p.relativePath);
        return true;
      })
    : [];

  if (patches.length === 0 && !opts.allowEmpty) {
    throw new Error("Code agent produced no file changes — try rephrasing your request");
  }

  if (patches.length > 0) {
    applyFilePatches(input.outputDir, patches);
    sanitizeAppSources(input.outputDir);
    normalizeLightShell(input.outputDir, input.designBrief?.appName);
    ensureLinkedPages(input.outputDir);
    indexProjectSources(input.outputDir);
    console.log(`[codeAgent] ${opts.label} — ${patches.length} patch(es): ${patches.map((p) => p.relativePath).join(", ")}`);
  }

  return {
    label: result.data.label || input.prompt.slice(0, 40),
    patches,
    latencyMs: result.latencyMs,
    usage: result.usage,
  };
}

function needsExtraPages(prompt: string, brief?: LayoutIntent): boolean {
  const text = `${prompt} ${brief?.sections.map((s) => s.name).join(" ") ?? ""}`.toLowerCase();
  return /\b(product|shop|store|cart|checkout|about|contact|pricing|blog|gallery|menu|catalog|order|calendar|booking|directory|dashboard|team|room)\b/.test(
    text,
  );
}

function buildSketchUserPrompt(prompt: string, brief?: LayoutIntent, architectPlan?: string): string {
  const sections = (brief?.sections ?? []).filter((s) => s.name !== "Implementation plan");
  const checklist = sections
    .map(
      (s, i) =>
        `${i + 1}. "${s.name}" (${s.layout}) — ${s.purpose}`,
    )
    .join("\n");

  return `Build a dashboard page that FAITHFULLY matches the attached whiteboard sketch.

User request: "${prompt}"

MANDATORY — every item below must appear as a visible section heading in app/page.tsx:
${checklist || "(read sections from the sketch image)"}

Layout order from vision: ${brief?.hierarchy?.join(" → ") ?? "match the sketch"}

Architect plan: ${architectPlan ?? "follow the sketch"}

FORBIDDEN: generic KPI cards, "Total Users", "Recent Activity", marketing hero sections — unless they are in the sketch.
Use sidebar + main layout if the sketch shows one. Use tables/forms/cards as specified.`;
}

async function runScaffoldAgent(input: CodeAgentInput): Promise<CodeAgentResult> {
  const brief = input.designBrief
    ? `\nDesign brief:\n${JSON.stringify(input.designBrief, null, 2)}\n`
    : "";

  const sketchMode = input.sketchMode || Boolean(input.imageBase64);
  const coreSystem = sketchMode ? SKETCH_SCAFFOLD_CORE_SYSTEM : SCAFFOLD_CORE_SYSTEM;
  const coreUserText = sketchMode
    ? buildSketchUserPrompt(input.prompt, input.designBrief, input.architectPlan)
    : `Build the core site from this request.\n\nUser request: "${input.prompt}"${brief}`;

  const core = await callCodeAgent(input, {
    system: coreSystem,
    userText: coreUserText,
    label: sketchMode ? "code-scaffold-sketch" : "code-scaffold-core",
    maxTokens: SCAFFOLD_CORE_MAX_TOKENS,
    scaffoldPagesOnly: true,
  });

  restoreScaffoldShell(
    input.outputDir,
    input.designBrief?.appName || "Site",
    input.designBrief,
  );

  let totalLatency = core.latencyMs;
  let allPatches = [...core.patches];
  let label = core.label;

  // Sketch dashboards stay on one page; only add routes for explicit multi-page shops etc.
  if (!sketchMode && needsExtraPages(input.prompt, input.designBrief)) {
    const { context: fileContext, meta } = await gatherMemoryFileContext(input.outputDir, input.prompt);
    if (meta.source === "memory") {
      console.log(
        `[memory] scaffold pages context: ${meta.selectedFiles}/${meta.totalFiles} files, ${meta.latencyMs}ms`,
      );
    }
    const pages = await callCodeAgent(input, {
      system: SCAFFOLD_PAGES_SYSTEM,
      userText: `Add extra pages for this site.\n\nUser request: "${input.prompt}"${brief}\n\n${fileContext}`,
      label: "code-scaffold-pages",
      maxTokens: SCAFFOLD_PAGES_MAX_TOKENS,
      allowEmpty: true,
      scaffoldPagesOnly: true,
    });
    totalLatency += pages.latencyMs;
    allPatches = [...allPatches, ...pages.patches];
    if (pages.patches.length > 0) label = pages.label;
  }

  return { label, patches: allPatches, latencyMs: totalLatency, usage: core.usage };
}

async function runEditAgent(input: CodeAgentInput): Promise<CodeAgentResult> {
  const { context: fileContext, meta } = await gatherMemoryFileContext(input.outputDir, input.prompt);
  if (meta.source === "memory") {
    console.log(
      `[memory] edit context: ${meta.selectedFiles}/${meta.totalFiles} files, ${meta.indexedNodes ?? 0} nodes, ${meta.latencyMs}ms`,
    );
  }
  const brief = input.designBrief
    ? `\nDesign brief (use as inspiration, not a rigid schema):\n${JSON.stringify(input.designBrief, null, 2)}\n`
    : "";

  const result = await callCodeAgent(input, {
    system: CODE_AGENT_SYSTEM,
    userText: `Edit the existing website to fulfill this request.\n\nUser request: "${input.prompt}"${brief}\n\n${fileContext}\n\nOutput patches JSON.`,
    label: "code-edit",
    maxTokens: EDIT_MAX_TOKENS,
  });

  return result;
}
