import {
  LAYOUT_INTENT_JSON_SCHEMA,
  LayoutIntentSchema,
  createEmptyAppModel,
  type AgentRole,
  type AppModel,
  type LayoutIntent,
} from "@monora/core";
import {
  buildUserContent,
  cerebrasChat,
  type ChatMessage,
} from "../llm/cerebras.js";
import { runCodeAgent, runColorEditAgent } from "./codeAgent.js";
import { patchThemeInFiles, stubModelFromRoutes } from "./fileBuilder.js";
import { generateNextApp } from "@monora/codegen";
import { verifyAndFixFileBuild } from "../preview/verifyFileBuild.js";
import { isFullRebuildPrompt } from "./modelEditor.js";
import {
  changesFromEditIntent,
  detectEditIntent,
  editStepLabel,
  isColorChangePrompt,
  isThemeOnlyEdit,
  parseColorFromPrompt,
} from "./promptEdits.js";
import {
  analyzePrompt,
  analyzedToLayoutIntent,
  mergeLayoutIntent,
  minimalLayoutIntent,
  sketchLayoutIntent,
} from "./promptAnalyzer.js";
import {
  cacheEffect,
  getHeadStep,
  getModelAtStep,
  insertReceipt,
  insertStep,
  updateStepModel,
} from "../store/db.js";
import type { PipelineEvent } from "@monora/core";
import {
  invalidatePreviewCache,
  prewarmPreview,
} from "../preview/manager.js";
import {
  copyStepSnapshot,
  getStepSnapshotDir,
  snapshotExists,
} from "../preview/stepSnapshots.js";
import { listPageRoutes, readSiteName, siteFilesExist } from "../preview/fileOps.js";

const VISION_SYSTEM = `You are VisionAgent for Monora. Read the user's prompt carefully and extract a specific layoutIntent.
The appName MUST reflect what the user asked for (not "My App" or "Demo").
sections: 4-6 items with concrete names from the prompt (e.g. "Team Directory", "Booking Calendar").
Each section needs a detailed purpose sentence (20+ chars) and layout: "grid", "table", or "form".
colors: distinctive hex primary, soft background, readable text — match the domain mood.
hierarchy: ordered list of page regions. Output JSON only.`;

const SKETCH_VISION_SYSTEM = `You are VisionAgent for Monora. The user attached a WHITEBOARD SKETCH, wireframe, or screenshot.
Your job is to read the IMAGE and extract layoutIntent that FAITHFULLY matches what is drawn — not a generic template.

Rules:
1. Read every visible label, box, table header, nav item, and button text in the image
2. appName: use the title/header from the sketch (e.g. "HR Team Portal"), or infer from the prompt
3. sections: one entry per distinct region in the sketch (sidebar items, tables, forms, calendars, card grids)
   - Use the EXACT names written on the sketch (e.g. "Upcoming Bookings", "Book a Room", "Team Directory")
   - purpose: describe what that region contains based on what you see (columns, fields, cards)
   - layout: "table" for grids/tables, "form" for input areas, "grid" for card layouts
4. hierarchy: describe spatial structure top-to-bottom (e.g. "top header bar", "left sidebar", "main bookings table", "team cards", "booking form", "calendar")
5. colors: infer from sketch if colored markers used; else professional defaults for the domain
6. Do NOT invent sections that are not in the sketch. Do NOT use generic SaaS section names unless they appear in the image.

Output layoutIntent JSON only.`;

const INCREMENTAL_VISION_SYSTEM = (siteName: string) => `You are VisionAgent for Monora. The user wants to EDIT an existing site named "${siteName}".
Extract layoutIntent for ONLY what they asked to add or change.
CRITICAL: appName MUST remain "${siteName}" — do NOT rename the site unless the user explicitly asks.
sections: only sections for NEW content being added (e.g. for a Contact page: "Contact Form", "Office Info").
colors: keep existing unless user asked for color changes. Output JSON only.`;

const ARCHITECT_SYSTEM = `You are ArchitectAgent for Monora. The user wants a website built or edited.
Read their prompt and the layoutIntent, then output a concise implementation plan (2-4 sentences):
what pages/sections to create, key UI elements, tone, and any technical notes for the code agent.
Be specific to their request — not a generic template. Plain text only, no JSON.`;

const SKETCH_ARCHITECT_SYSTEM = `You are ArchitectAgent for Monora. The user provided a whiteboard sketch or wireframe image.
Write a concrete implementation plan (3-5 sentences) for the Code Agent to reproduce the sketch faithfully:
- Layout structure (sidebar + main? top nav? single dashboard page?)
- Each section from the sketch with UI type (table columns, form fields, card grid, calendar)
- Navigation items and where they link
- Visual tone (internal tool, not marketing landing page)
Tell the code agent to match the sketch labels and section arrangement — NOT a generic hero landing page.`;

async function runArchitectBrief(
  input: PipelineInput,
  layoutIntent: LayoutIntent,
  opts?: { sketchMode?: boolean },
): Promise<AgentMeta & { plan: string }> {
  input.onEvent?.({ type: "agent:start", role: "architect" });

  try {
    const system = opts?.sketchMode ? SKETCH_ARCHITECT_SYSTEM : ARCHITECT_SYSTEM;
    const messages: ChatMessage[] = [
      { role: "system", content: system },
      {
        role: "user",
        content: buildUserContent(
          `User prompt: "${input.prompt}"\n\nLayout intent:\n${JSON.stringify(layoutIntent, null, 2)}\n\nOutput implementation plan.`,
          opts?.sketchMode ? input.imageBase64 : undefined,
        ),
      },
    ];

    const result = await cerebrasChat<{ plan: string }>({
      apiKey: input.apiKey,
      messages,
      label: "architect",
      schema: {
        name: "ArchitectPlan",
        schema: {
          type: "object",
          properties: { plan: { type: "string" } },
          required: ["plan"],
          additionalProperties: false,
        },
      },
    });

    const plan = result.data.plan?.trim() || input.prompt;

    input.onEvent?.({ type: "agent:done", role: "architect", latencyMs: result.latencyMs });
    return {
      plan: plan || input.prompt,
      latencyMs: result.latencyMs,
      reused: false,
      usage: result.usage,
      timeInfo: result.timeInfo,
    };
  } catch (err) {
    console.warn("[pipeline] architect brief failed:", err);
    input.onEvent?.({ type: "agent:done", role: "architect", latencyMs: 0 });
    return { plan: input.prompt, latencyMs: 0, reused: false };
  }
}

async function runCodeAgentStep(
  input: PipelineInput,
  snapDir: string,
  layoutIntent: LayoutIntent,
  architectPlan: string,
  opts: { scaffold?: boolean; sketchMode?: boolean },
): Promise<AgentMeta & { label: string }> {
  const brief: LayoutIntent = {
    ...layoutIntent,
    sections: [
      ...layoutIntent.sections,
      {
        name: "Implementation plan",
        purpose: architectPlan,
        layout: "grid",
      },
    ],
  };

  const coder = await runCodeAgent({
    apiKey: input.apiKey,
    prompt: input.prompt,
    outputDir: snapDir,
    imageBase64: input.imageBase64,
    designBrief: brief,
    architectPlan,
    scaffold: opts.scaffold,
    sketchMode: opts.sketchMode,
    onEvent: input.onEvent,
  });

  input.onEvent?.({ type: "agent:done", role: "builder", latencyMs: coder.latencyMs });

  await verifyAndFixFileBuild({
    outputDir: snapDir,
    apiKey: input.apiKey,
    onEvent: input.onEvent,
  });

  return {
    label: coder.label,
    latencyMs: coder.latencyMs,
    reused: false,
    usage: coder.usage,
  };
}

export type PipelineInput = {
  projectId: string;
  prompt: string;
  imageBase64?: string;
  apiKey: string;
  fromStep?: number;
  onEvent?: (event: PipelineEvent) => void;
};

export type PipelineResult = {
  stepId: number;
  label: string;
  model: AppModel;
  branchedFrom?: number;
  receipts: Array<{
    role: AgentRole;
    latencyMs: number;
    reused: boolean;
    usage?: {
      promptTokens?: number;
      completionTokens?: number;
      totalTokens?: number;
    };
    timeInfo?: Record<string, unknown>;
  }>;
};

type AgentMeta = {
  latencyMs: number;
  reused: boolean;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  timeInfo?: Record<string, unknown>;
};

function siteExistsAtStep(projectId: string, stepId: number): boolean {
  if (!snapshotExists(projectId, stepId)) return false;
  return siteFilesExist(getStepSnapshotDir(projectId, stepId));
}

async function runVision(
  input: PipelineInput,
  localIntent: LayoutIntent,
  opts?: { preserveSiteName?: string; sketchMode?: boolean },
): Promise<AgentMeta & { layoutIntent: LayoutIntent }> {
  input.onEvent?.({ type: "agent:start", role: "vision" });

  const system = opts?.preserveSiteName
    ? INCREMENTAL_VISION_SYSTEM(opts.preserveSiteName)
    : opts?.sketchMode
      ? SKETCH_VISION_SYSTEM
      : VISION_SYSTEM;

  const hintText = opts?.sketchMode
    ? `User prompt: "${input.prompt}"\n\nIf the image is unclear, fallback hint:\n${JSON.stringify(localIntent, null, 2)}\n\nRead the attached sketch and output layoutIntent JSON.`
    : `User prompt: "${input.prompt}"\n\nLocal analysis hint (use or improve):\n${JSON.stringify(localIntent, null, 2)}\n\nOutput layoutIntent JSON.`;

  try {
    const messages: ChatMessage[] = [
      { role: "system", content: system },
      {
        role: "user",
        content: buildUserContent(hintText, input.imageBase64),
      },
    ];

    const result = await cerebrasChat<LayoutIntent>({
      apiKey: input.apiKey,
      messages,
      label: opts?.sketchMode ? "vision-sketch" : "vision",
      schema: { name: "LayoutIntent", schema: LAYOUT_INTENT_JSON_SCHEMA as Record<string, unknown> },
    });

    const parsed = LayoutIntentSchema.parse(result.data);
    let layoutIntent = opts?.sketchMode
      ? sketchLayoutIntent(parsed, input.prompt)
      : mergeLayoutIntent(parsed, localIntent);
    if (opts?.preserveSiteName) {
      layoutIntent = { ...layoutIntent, appName: opts.preserveSiteName };
    }
    input.onEvent?.({ type: "agent:done", role: "vision", latencyMs: result.latencyMs });
    return {
      layoutIntent,
      latencyMs: result.latencyMs,
      reused: false,
      usage: result.usage,
      timeInfo: result.timeInfo,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (opts?.sketchMode) {
      console.error("[pipeline] vision failed on sketch:", message);
      throw new Error(
        `Could not read the attached sketch (${message}). Try a clearer photo or a smaller image.`,
      );
    }
    console.warn("[pipeline] vision failed, using local analysis:", err);
    input.onEvent?.({ type: "agent:done", role: "vision", latencyMs: 0 });
    const layoutIntent = opts?.preserveSiteName
      ? { ...localIntent, appName: opts.preserveSiteName }
      : localIntent;
    return { layoutIntent, latencyMs: 0, reused: false };
  }
}

/** Architect produces a design brief for the code agent — not a rigid blueprint. */
function stubModelFromDir(projectId: string, outputDir: string): AppModel {
  const siteName = readSiteName(outputDir);
  return stubModelFromRoutes(projectId, siteName, listPageRoutes(outputDir));
}

function ensureScaffold(outputDir: string, projectId: string): void {
  if (siteFilesExist(outputDir)) return;
  const empty = createEmptyAppModel(projectId, "Site");
  generateNextApp(empty, { outputDir, projectId, syncTemplate: true });
}

async function commitFileStep(
  input: PipelineInput,
  baseStep: number,
  head: number,
  label: string,
  receipts: PipelineResult["receipts"],
  build: (snapDir: string, stepId: number) => AppModel | Promise<AppModel>,
): Promise<PipelineResult> {
  const placeholder = createEmptyAppModel(input.projectId, "Site");
  const stepId = insertStep(input.projectId, label, placeholder, input.prompt, baseStep);
  const snapDir = getStepSnapshotDir(input.projectId, stepId);

  if (siteExistsAtStep(input.projectId, baseStep)) {
    copyStepSnapshot(input.projectId, baseStep, stepId);
  }

  const model = await build(snapDir, stepId);
  updateStepModel(stepId, model);

  invalidatePreviewCache(input.projectId);
  void prewarmPreview(input.projectId, model, stepId);

  for (const receipt of receipts) {
    insertReceipt(stepId, input.projectId, receipt.role, true, `${receipt.role.toUpperCase()}_DONE`, `${receipt.role} completed`, {
      latencyMs: receipt.latencyMs,
      usage: receipt.usage,
      timeInfo: receipt.timeInfo,
    });
    cacheEffect(`${receipt.role}-step`, { stepId, role: receipt.role }, receipt, {
      projectId: input.projectId,
      stepId,
      role: receipt.role,
      reused: receipt.reused,
    });
  }

  input.onEvent?.({ type: "step:created", stepId, label, headStep: stepId });

  return {
    stepId,
    label,
    model,
    branchedFrom: input.fromStep && input.fromStep !== head ? input.fromStep : undefined,
    receipts,
  };
}

export async function runPipeline(input: PipelineInput): Promise<PipelineResult> {
  const head = getHeadStep(input.projectId);
  const baseStep = input.fromStep ?? head;
  console.log(
    `[pipeline] generate start project=${input.projectId} fromStep=${baseStep} (head=${head}) prompt="${input.prompt.slice(0, 80)}…"`,
  );

  const currentModel = getModelAtStep(input.projectId, baseStep);
  if (!currentModel) throw new Error("Project or step not found");

  const hasExistingSite = siteExistsAtStep(input.projectId, baseStep);
  const sketchMode = Boolean(input.imageBase64);
  const fullRebuild = isFullRebuildPrompt(input.prompt) || sketchMode;
  const analyzed = analyzePrompt(input.prompt);

  // Follow-up edits (no sketch) → Vision → Architect → Code Agent patch
  if (hasExistingSite && !fullRebuild) {
    const baseSnapDir = getStepSnapshotDir(input.projectId, baseStep);
    const siteName = readSiteName(baseSnapDir);
    const currentModelStub = getModelAtStep(input.projectId, baseStep)!;

    const intent = detectEditIntent(input.prompt, currentModelStub, { fromStep: input.fromStep });

    if (isThemeOnlyEdit(intent)) {
      const changes = changesFromEditIntent(intent, currentModelStub);
      if (changes.length > 0) {
        console.log(`[pipeline] theme file patch — ${intent.kind}`);
        input.onEvent?.({ type: "agent:start", role: "vision" });
        input.onEvent?.({ type: "agent:done", role: "vision", latencyMs: 0 });
        input.onEvent?.({ type: "agent:start", role: "architect" });
        input.onEvent?.({ type: "agent:done", role: "architect", latencyMs: 0 });
        input.onEvent?.({ type: "agent:start", role: "builder" });
        input.onEvent?.({ type: "agent:done", role: "builder", latencyMs: 0 });
        const receipts: PipelineResult["receipts"] = [
          { role: "vision", latencyMs: 0, reused: false },
          { role: "architect", latencyMs: 0, reused: false },
          { role: "builder", latencyMs: 0, reused: true },
        ];
        return commitFileStep(input, baseStep, head, editStepLabel(intent, input.prompt, currentModelStub), receipts, (snapDir, _stepId) => {
          for (const change of changes) {
            if (change.type === "setTheme") patchThemeInFiles(snapDir, change.theme);
          }
          return { ...currentModelStub, theme: { ...currentModelStub.theme, ...(changes[0]?.type === "setTheme" ? changes[0].theme : {}) } };
        });
      }
    }

    if (intent.kind === "recolor" || isColorChangePrompt(input.prompt)) {
      const primary =
        intent.kind === "recolor" ? intent.primary : parseColorFromPrompt(input.prompt) ?? undefined;
      console.log(`[pipeline] color edit — primary=${primary ?? "unspecified"}`);

      input.onEvent?.({ type: "agent:start", role: "vision" });
      input.onEvent?.({ type: "agent:done", role: "vision", latencyMs: 0 });
      input.onEvent?.({ type: "agent:start", role: "architect" });
      input.onEvent?.({ type: "agent:done", role: "architect", latencyMs: 0 });

      return commitFileStep(
        input,
        baseStep,
        head,
        primary ? `Theme → ${primary}` : editStepLabel(intent, input.prompt, currentModelStub),
        [
          { role: "vision", latencyMs: 0, reused: false },
          { role: "architect", latencyMs: 0, reused: false },
        ],
        async (snapDir, stepId) => {
          if (primary) patchThemeInFiles(snapDir, { primary });
          input.onEvent?.({ type: "agent:start", role: "builder" });
          const built = await runColorEditAgent({
            apiKey: input.apiKey,
            prompt: input.prompt,
            outputDir: snapDir,
            onEvent: input.onEvent,
          });
          await verifyAndFixFileBuild({
            outputDir: snapDir,
            apiKey: input.apiKey,
            onEvent: input.onEvent,
          });
          input.onEvent?.({ type: "agent:done", role: "builder", latencyMs: built.latencyMs });
          insertReceipt(stepId, input.projectId, "builder", true, "BUILDER_DONE", built.label, {
            latencyMs: built.latencyMs,
            usage: built.usage,
          });
          return {
            ...currentModelStub,
            theme: primary ? { ...currentModelStub.theme, primary } : currentModelStub.theme,
          };
        },
      );
    }

    const localIntent = analyzedToLayoutIntent(analyzed);
    localIntent.appName = siteName;

    const vision = await runVision(input, localIntent, {
      preserveSiteName: siteName,
      sketchMode: false,
    });
    const architect = await runArchitectBrief(input, vision.layoutIntent, { sketchMode: false });

    return commitFileStep(
      input,
      baseStep,
      head,
      input.prompt.slice(0, 40),
      [
        {
          role: "vision",
          latencyMs: vision.latencyMs,
          reused: vision.reused,
          usage: vision.usage,
          timeInfo: vision.timeInfo,
        },
        {
          role: "architect",
          latencyMs: architect.latencyMs,
          reused: architect.reused,
          usage: architect.usage,
          timeInfo: architect.timeInfo,
        },
      ],
      async (snapDir, stepId) => {
        const built = await runCodeAgentStep(input, snapDir, vision.layoutIntent, architect.plan, {
          scaffold: false,
          sketchMode: false,
        });
        insertReceipt(
          stepId,
          input.projectId,
          "builder",
          true,
          "BUILDER_DONE",
          "Code agent completed",
          { latencyMs: built.latencyMs, usage: built.usage },
        );
        return stubModelFromDir(input.projectId, snapDir);
      },
    );
  }

  // First build, full rebuild, or sketch upload → scaffold page from vision
  const localIntent = sketchMode ? minimalLayoutIntent(input.prompt) : analyzedToLayoutIntent(analyzed);

  const vision = await runVision(input, localIntent, { sketchMode });
  const architect = await runArchitectBrief(input, vision.layoutIntent, { sketchMode });

  console.log(
    `[pipeline] sketch=${sketchMode} layoutIntent sections: ${vision.layoutIntent.sections.map((s) => s.name).join(", ")}`,
  );

  return commitFileStep(
    input,
    baseStep,
    head,
    vision.layoutIntent.appName || "App built",
    [
      {
        role: "vision",
        latencyMs: vision.latencyMs,
        reused: vision.reused,
        usage: vision.usage,
        timeInfo: vision.timeInfo,
      },
      {
        role: "architect",
        latencyMs: architect.latencyMs,
        reused: architect.reused,
        usage: architect.usage,
        timeInfo: architect.timeInfo,
      },
    ],
    async (snapDir, stepId) => {
      ensureScaffold(snapDir, input.projectId);
      const built = await runCodeAgentStep(input, snapDir, vision.layoutIntent, architect.plan, {
        scaffold: true,
        sketchMode,
      });
      insertReceipt(
        stepId,
        input.projectId,
        "builder",
        true,
        "BUILDER_DONE",
        "Code agent completed",
        { latencyMs: built.latencyMs, usage: built.usage },
      );
      return stubModelFromDir(input.projectId, snapDir);
    },
  );
}
