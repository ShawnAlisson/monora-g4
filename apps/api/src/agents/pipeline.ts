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
import { runCodeAgent } from "./codeAgent.js";
import { patchThemeInFiles, stubModelFromRoutes } from "./fileBuilder.js";
import { generateNextApp } from "@monora/codegen";
import { verifyAndFixFileBuild } from "../preview/verifyFileBuild.js";
import { isFullRebuildPrompt } from "./modelEditor.js";
import {
  changesFromEditIntent,
  detectEditIntent,
  editStepLabel,
  isThemeOnlyEdit,
} from "./promptEdits.js";
import {
  analyzePrompt,
  analyzedToLayoutIntent,
  mergeLayoutIntent,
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

const INCREMENTAL_VISION_SYSTEM = (siteName: string) => `You are VisionAgent for Monora. The user wants to EDIT an existing site named "${siteName}".
Extract layoutIntent for ONLY what they asked to add or change.
CRITICAL: appName MUST remain "${siteName}" — do NOT rename the site unless the user explicitly asks.
sections: only sections for NEW content being added (e.g. for a Contact page: "Contact Form", "Office Info").
colors: keep existing unless user asked for color changes. Output JSON only.`;

const ARCHITECT_SYSTEM = `You are ArchitectAgent for Monora. The user wants a website built or edited.
Read their prompt and the layoutIntent, then output a concise implementation plan (2-4 sentences):
what pages/sections to create, key UI elements, tone, and any technical notes for the code agent.
Be specific to their request — not a generic template. Plain text only, no JSON.`;

async function runArchitectBrief(
  input: PipelineInput,
  layoutIntent: LayoutIntent,
): Promise<AgentMeta & { plan: string }> {
  input.onEvent?.({ type: "agent:start", role: "architect" });

  try {
    const messages: ChatMessage[] = [
      { role: "system", content: ARCHITECT_SYSTEM },
      {
        role: "user",
        content: `User prompt: "${input.prompt}"\n\nLayout intent:\n${JSON.stringify(layoutIntent, null, 2)}\n\nOutput implementation plan.`,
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
  opts: { scaffold?: boolean },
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
    scaffold: opts.scaffold,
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
  opts?: { preserveSiteName?: string },
): Promise<AgentMeta & { layoutIntent: LayoutIntent }> {
  input.onEvent?.({ type: "agent:start", role: "vision" });

  const system = opts?.preserveSiteName
    ? INCREMENTAL_VISION_SYSTEM(opts.preserveSiteName)
    : VISION_SYSTEM;

  try {
    const messages: ChatMessage[] = [
      { role: "system", content: system },
      {
        role: "user",
        content: buildUserContent(
          `User prompt: "${input.prompt}"\n\nLocal analysis hint (use or improve):\n${JSON.stringify(localIntent, null, 2)}\n\nOutput layoutIntent JSON.`,
          input.imageBase64,
        ),
      },
    ];

    const result = await cerebrasChat<LayoutIntent>({
      apiKey: input.apiKey,
      messages,
      label: "vision",
      schema: { name: "LayoutIntent", schema: LAYOUT_INTENT_JSON_SCHEMA as Record<string, unknown> },
    });

    const parsed = LayoutIntentSchema.parse(result.data);
    let layoutIntent = mergeLayoutIntent(parsed, localIntent);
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
  const fullRebuild = isFullRebuildPrompt(input.prompt);
  const analyzed = analyzePrompt(input.prompt);

  // Follow-up → Vision → Architect plan → Code Agent (direct file edits) → verify build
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

    const localIntent = analyzedToLayoutIntent(analyzed);
    localIntent.appName = siteName;

    const vision = await runVision(input, localIntent, { preserveSiteName: siteName });
    const architect = await runArchitectBrief(input, vision.layoutIntent);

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

  // First build or rebuild → Vision → Architect plan → Code Agent scaffold → verify build
  const localIntent = analyzedToLayoutIntent(analyzed);

  const vision = await runVision(input, localIntent);
  const architect = await runArchitectBrief(input, vision.layoutIntent);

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
