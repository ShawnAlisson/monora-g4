import type { LayoutIntent, PipelineEvent } from "@monora/core";
import { buildUserContent, cerebrasChat, type ChatMessage } from "../llm/cerebras.js";
import { applyFilePatches, type FilePatch } from "./buildFixCodegen.js";
import { isProtectedPatchPath, sanitizeAppSources } from "./codeSanitize.js";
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
7. patches must be non-empty when the user asked for a change`;

const SCAFFOLD_CORE_SYSTEM = `You are Monora Code Agent building the CORE of a new Next.js 15 website.

Output JSON patches for EXACTLY these files (no others in this step):
1. app/globals.css — theme colors as CSS variables
2. app/layout.tsx — root layout, metadata, font
3. app/page.tsx — polished home page matching the user's vision

Stack: App Router, React 19, Tailwind. Only @/components/ui/button and @/components/ui/card exist. Use next/link for nav links.
Keep each file concise but complete. Valid TypeScript + JSX. No toast, input, or textarea components.

Output: { "label": "Built …", "patches": [{ "relativePath": "...", "content": "full file" }] }
Maximum 3 patches. Do not create sub-routes yet — link to "#" or in-page sections if needed.`;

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

export { gatherHeuristicFileContext as gatherFileContext } from "../memory/heuristicFileContext.js";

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
    ? result.data.patches.filter(
        (p) => p.relativePath && p.content && !isProtectedPatchPath(p.relativePath),
      )
    : [];

  if (patches.length === 0 && !opts.allowEmpty) {
    throw new Error("Code agent produced no file changes — try rephrasing your request");
  }

  if (patches.length > 0) {
    applyFilePatches(input.outputDir, patches);
    sanitizeAppSources(input.outputDir);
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
  return /\b(product|shop|store|cart|checkout|about|contact|pricing|blog|gallery|menu|catalog|order)\b/.test(
    text,
  );
}

async function runScaffoldAgent(input: CodeAgentInput): Promise<CodeAgentResult> {
  const brief = input.designBrief
    ? `\nDesign brief:\n${JSON.stringify(input.designBrief, null, 2)}\n`
    : "";

  const core = await callCodeAgent(input, {
    system: SCAFFOLD_CORE_SYSTEM,
    userText: `Build the core site from this request.\n\nUser request: "${input.prompt}"${brief}`,
    label: "code-scaffold-core",
    maxTokens: SCAFFOLD_CORE_MAX_TOKENS,
  });

  let totalLatency = core.latencyMs;
  let allPatches = [...core.patches];
  let label = core.label;

  if (needsExtraPages(input.prompt, input.designBrief)) {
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
