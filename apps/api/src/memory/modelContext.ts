import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import type { AppModel } from "@monora/core";
import { summarizeModelForEditor, type ModelEditorSummary } from "../agents/modelEditor.js";
import { indexRepository, isMemoryEnabled, searchGraphSemantic } from "./codebaseMemory.js";
import { promptTokens } from "./promptTokens.js";

export type MemoryModelContextMeta = {
  source: "memory" | "full";
  project?: string;
  indexedNodes?: number;
  matchedComponents: number;
  totalComponents: number;
  latencyMs: number;
};

export type MemoryModelContextResult = {
  summary: ModelEditorSummary;
  meta: MemoryModelContextMeta;
  materializedDir?: string;
};

function isDescendant(model: AppModel, nodeId: string, rootId: string): boolean {
  if (nodeId === rootId) return true;
  let current: string | null = nodeId;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    if (current === rootId) return true;
    let parent: string | null = null;
    for (const node of Object.values(model.components)) {
      if (node.children.includes(current)) {
        parent = node.id;
        break;
      }
    }
    current = parent;
  }
  return false;
}

export function materializeModelForMemory(model: AppModel, dir: string): void {
  rmSync(dir, { recursive: true, force: true });
  const componentsDir = join(dir, "components");
  const pagesDir = join(dir, "pages");
  mkdirSync(componentsDir, { recursive: true });
  mkdirSync(pagesDir, { recursive: true });

  writeFileSync(join(dir, "theme.ts"), `/** App theme */\nexport const theme = ${JSON.stringify(model.theme, null, 2)};\n`);
  writeFileSync(join(dir, "app.ts"), `/** App metadata */\nexport const appName = ${JSON.stringify(model.name)};\n`);

  for (const page of model.pages) {
    const pageFile = join(pagesDir, `${page.id}.ts`);
    writeFileSync(
      pageFile,
      `/** Page: ${page.title} (${page.path}) */\nexport const page = ${JSON.stringify(page, null, 2)};\n`,
    );
  }

  for (const comp of Object.values(model.components)) {
    const pageIds = model.pages
      .filter((p) => isDescendant(model, comp.id, p.rootId))
      .map((p) => p.id);
    const content = `/** @monora-component type=${comp.type} id=${comp.id} pages=${pageIds.join(",")} */
export const componentId = ${JSON.stringify(comp.id)};
export const componentType = ${JSON.stringify(comp.type)};
export const props = ${JSON.stringify(comp.props, null, 2)};
export const children = ${JSON.stringify(comp.children)};
`;
    writeFileSync(join(componentsDir, `${comp.id}.tsx`), content);
  }
}

function componentIdFromHit(filePath: string | undefined): string | null {
  if (!filePath) return null;
  const match = filePath.match(/[/\\]components[/\\]([^/\\]+)\.tsx$/);
  return match?.[1] ?? null;
}

function filterModelSummary(full: ModelEditorSummary, matchedIds: Set<string>): ModelEditorSummary {
  const always = new Set(
    full.components
      .filter((c) => c.type === "Navbar" || c.type === "Footer" || c.type === "Hero")
      .map((c) => c.id),
  );

  const keep = new Set([...matchedIds, ...always]);

  return {
    ...full,
    components: full.components.filter((c) => keep.has(c.id)),
    buttons: full.buttons.filter((b) => keep.has(b.id)),
  };
}

export function gatherFullModelContext(model: AppModel): MemoryModelContextResult {
  const full = summarizeModelForEditor(model);
  return {
    summary: full,
    meta: {
      source: "full",
      matchedComponents: full.components.length,
      totalComponents: Object.keys(model.components).length,
      latencyMs: 0,
    },
  };
}

export async function gatherMemoryModelContext(
  model: AppModel,
  prompt: string,
  opts?: { materializedDir?: string; retainDir?: boolean },
): Promise<MemoryModelContextResult> {
  const started = performance.now();
  const full = summarizeModelForEditor(model);
  const totalComponents = Object.keys(model.components).length;

  if (!isMemoryEnabled()) {
    return {
      summary: full,
      meta: {
        source: "full",
        matchedComponents: full.components.length,
        totalComponents,
        latencyMs: Math.round(performance.now() - started),
      },
    };
  }

  const dir = opts?.materializedDir ?? join(tmpdir(), "monora-model-memory", randomUUID());

  try {
    materializeModelForMemory(model, dir);
    const index = indexRepository(dir, { mode: "fast" });
    const tokens = promptTokens(prompt.toLowerCase());
    const graph = searchGraphSemantic(index.project, tokens, 16);

    const matchedIds = new Set<string>();
    for (const hit of graph.results) {
      const fromPath = componentIdFromHit(hit.file_path);
      if (fromPath && model.components[fromPath]) matchedIds.add(fromPath);
      if (hit.name && model.components[hit.name]) matchedIds.add(hit.name);
    }

    if (/theme|dark|light|color|green|navbar|toggle/i.test(prompt)) {
      for (const comp of Object.values(model.components)) {
        if (comp.type === "Navbar" || comp.type === "Hero") matchedIds.add(comp.id);
      }
    }

    const summary: ModelEditorSummary =
      matchedIds.size > 0 ? filterModelSummary(full, matchedIds) : full;

    if (!opts?.retainDir && !opts?.materializedDir) {
      rmSync(dir, { recursive: true, force: true });
    }

    return {
      summary,
      meta: {
        source: "memory",
        project: index.project,
        indexedNodes: index.nodes,
        matchedComponents: summary.components.length,
        totalComponents,
        latencyMs: Math.round(performance.now() - started),
      },
      materializedDir: opts?.retainDir || opts?.materializedDir ? dir : undefined,
    };
  } catch (err) {
    console.warn("[memory] model context fallback:", err instanceof Error ? err.message : err);
    if (!opts?.materializedDir) {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    }
    return {
      summary: full,
      meta: {
        source: "full",
        matchedComponents: full.components.length,
        totalComponents,
        latencyMs: Math.round(performance.now() - started),
      },
    };
  }
}
