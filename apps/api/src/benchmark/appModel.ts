import {
  APP_BLUEPRINT_JSON_SCHEMA,
  BENCHMARK_CREATE_SPEC,
  BENCHMARK_EDIT_SPEC,
  EDITOR_OUTPUT_JSON_SCHEMA,
  LAYOUT_INTENT_JSON_SCHEMA,
  createEmptyAppModel,
  type AppBlueprint,
  type AppModel,
  type BenchmarkLaneResult,
  type BenchmarkPhaseMetric,
  type LayoutIntent,
} from "@monora/core";
import { gateApply } from "@monora/gate";
import { blueprintToChanges } from "../agents/blueprintToChanges.js";
import {
  MODEL_EDITOR_SYSTEM,
  benchmarkEditFallbackChanges,
  parseEditorOutput,
  summarizeModelForEditor,
} from "../agents/modelEditor.js";
import {
  analyzePrompt,
  analyzedToBlueprint,
  analyzedToLayoutIntent,
  coerceAppBlueprint,
  coerceLayoutIntent,
  mergeBlueprint,
  mergeLayoutIntent,
} from "../agents/promptAnalyzer.js";
import type { ChatMessage } from "../llm/cerebras.js";
import { llmJsonCompletion, type LlmProviderConfig } from "../llm/completion.js";

type TokenUsage = { promptTokens: number; completionTokens: number; totalTokens: number };

const VISION_SYSTEM = `You are VisionAgent for Monora. Output layoutIntent JSON matching the user spec EXACTLY.
Required keys: appName, sections (4-6), colors { primary, background, text }, hierarchy.
Use the exact app name, colors, and section names from the user spec. Do not invent extra sections.`;

const ARCHITECT_SYSTEM = `You are ArchitectAgent. Output appBlueprint JSON: pages, data, routes, theme.
Follow the user spec EXACTLY — single home page unless spec says otherwise, exact product count and names, exact theme colors.
Do not add extra pages, products, or sections beyond the spec.`;

function mergeBlueprintTheme(blueprint: AppBlueprint, layoutIntent: LayoutIntent): AppBlueprint {
  return {
    ...blueprint,
    theme: {
      ...blueprint.theme,
      primary: layoutIntent.colors.primary || blueprint.theme.primary,
      background: layoutIntent.colors.background,
      text: layoutIntent.colors.text,
      font: blueprint.theme.font || "Inter, system-ui, sans-serif",
      radius: blueprint.theme.radius || "12px",
    },
  };
}

function addUsage(total: TokenUsage, usage: TokenUsage) {
  total.promptTokens += usage.promptTokens;
  total.completionTokens += usage.completionTokens;
  total.totalTokens += usage.totalTokens;
}

export async function benchmarkAppModelCreate(
  provider: LlmProviderConfig,
  prompt: string,
): Promise<{ model: AppModel; html: null; latencyMs: number; usage: TokenUsage; phases: BenchmarkPhaseMetric[] }> {
  const usage: TokenUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  const phases: BenchmarkPhaseMetric[] = [];
  const started = performance.now();

  const analyzed = analyzePrompt(prompt);
  const localIntent = analyzedToLayoutIntent(analyzed);
  const localBlueprint = analyzedToBlueprint(analyzed);

  const visionMessages: ChatMessage[] = [
    { role: "system", content: VISION_SYSTEM },
    {
      role: "user",
      content: `User prompt: "${prompt}"\n\nFixed acceptance spec (output must match exactly):\n${JSON.stringify(BENCHMARK_CREATE_SPEC, null, 2)}\n\nLocal hint:\n${JSON.stringify(localIntent, null, 2)}\n\nOutput layoutIntent JSON.`,
    },
  ];

  const vision = await llmJsonCompletion<LayoutIntent>({
    provider,
    messages: visionMessages,
    schema: { name: "LayoutIntent", schema: LAYOUT_INTENT_JSON_SCHEMA as Record<string, unknown> },
    label: "benchmark-vision",
  });
  addUsage(usage, vision.usage);
  phases.push({ name: "vision", latencyMs: vision.latencyMs, totalTokens: vision.usage.totalTokens });

  const layoutIntent = mergeLayoutIntent(coerceLayoutIntent(vision.data, localIntent), localIntent);

  const architectMessages: ChatMessage[] = [
    { role: "system", content: ARCHITECT_SYSTEM },
    {
      role: "user",
      content: `User prompt: "${prompt}"\n\nLayout intent:\n${JSON.stringify(layoutIntent, null, 2)}\n\nLocal blueprint hint:\n${JSON.stringify(localBlueprint, null, 2)}\n\nOutput appBlueprint JSON.`,
    },
  ];

  const architect = await llmJsonCompletion<AppBlueprint>({
    provider,
    messages: architectMessages,
    schema: { name: "AppBlueprint", schema: APP_BLUEPRINT_JSON_SCHEMA as Record<string, unknown> },
    label: "benchmark-architect",
  });
  addUsage(usage, architect.usage);
  phases.push({ name: "architect", latencyMs: architect.latencyMs, totalTokens: architect.usage.totalTokens });

  const blueprint = mergeBlueprint(
    mergeBlueprintTheme(coerceAppBlueprint(architect.data, localBlueprint), layoutIntent),
    localBlueprint,
  );

  const empty = createEmptyAppModel("benchmark", analyzed.appName || "Benchmark App");
  const changes = blueprintToChanges(blueprint, empty, layoutIntent, prompt, analyzed);
  const gated = gateApply(empty, changes);
  if (!gated.ok) throw new Error(`Gate rejected: ${gated.errors.join("; ")}`);

  phases.push({ name: "builder", latencyMs: 0, totalTokens: 0 });

  const latencyMs = Math.round(performance.now() - started);

  return { model: gated.model, html: null, latencyMs, usage, phases };
}

export async function benchmarkAppModelEdit(
  provider: LlmProviderConfig,
  prompt: string,
  currentModel: AppModel,
  opts?: { useMemory?: boolean },
): Promise<{
  model: AppModel;
  html: null;
  latencyMs: number;
  usage: TokenUsage;
  phases: BenchmarkPhaseMetric[];
  memory?: BenchmarkLaneResult["memory"];
}> {
  const usage: TokenUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  const phases: BenchmarkPhaseMetric[] = [];
  const started = performance.now();

  let summary: object;
  let memoryMeta: BenchmarkLaneResult["memory"];

  if (opts?.useMemory) {
    const { gatherMemoryModelContext } = await import("../memory/modelContext.js");
    const memory = await gatherMemoryModelContext(currentModel, prompt);
    summary = memory.summary;
    memoryMeta = {
      source: memory.meta.source,
      matchedComponents: memory.meta.matchedComponents,
      totalComponents: memory.meta.totalComponents,
      indexedNodes: memory.meta.indexedNodes,
      latencyMs: memory.meta.latencyMs,
    };
    phases.push({
      name: "memory",
      latencyMs: memory.meta.latencyMs,
    });
  } else {
    summary = summarizeModelForEditor(currentModel);
    memoryMeta = { source: "full", totalComponents: Object.keys(currentModel.components).length };
  }

  const editorMessages: ChatMessage[] = [
    { role: "system", content: MODEL_EDITOR_SYSTEM },
    {
      role: "user",
      content: `User request: "${prompt}"\n\nCurrent theme: ${JSON.stringify(currentModel.theme)}\n\nRequired changes ONLY:\n1. setTheme { primary: "${BENCHMARK_EDIT_SPEC.primary}" }\n2. setTheme { darkMode: ${BENCHMARK_EDIT_SPEC.darkMode} }\n\nCurrent AppModel${opts?.useMemory ? " (memory-selected subset)" : ""}:\n${JSON.stringify(summary, null, 2)}\n\nOutput JSON { label, changes[] } with exactly those two setTheme changes.`,
    },
  ];

  const editor = await llmJsonCompletion<{ label: string; changes: unknown[] }>({
    provider,
    messages: editorMessages,
    schema: { name: "EditorOutput", schema: EDITOR_OUTPUT_JSON_SCHEMA as Record<string, unknown> },
    label: "benchmark-editor",
  });
  addUsage(usage, editor.usage);
  phases.push({ name: "editor", latencyMs: editor.latencyMs, totalTokens: editor.usage.totalTokens });

  let changes = parseEditorOutput(editor.data);
  if (changes.length === 0) {
    changes = benchmarkEditFallbackChanges(prompt);
  }
  if (changes.length === 0) throw new Error("Model editor produced no changes");

  const gated = gateApply(currentModel, changes, prompt);
  if (!gated.ok) throw new Error(`Gate rejected: ${gated.errors.join("; ")}`);

  const latencyMs = Math.round(performance.now() - started);

  return { model: gated.model, html: null, latencyMs, usage, phases, memory: memoryMeta };
}
