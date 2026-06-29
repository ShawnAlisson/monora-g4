import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { listGeneratedFiles } from "../preview/listFiles.js";
import { gatherHeuristicFileContext } from "./heuristicFileContext.js";
import {
  indexRepository,
  isMemoryEnabled,
  searchCodePattern,
  searchGraphSemantic,
} from "./codebaseMemory.js";
import { promptTokens } from "./promptTokens.js";

const CONTEXT_BYTE_LIMIT = 96_000;
const ALWAYS_INCLUDE = new Set(["app/layout.tsx", "app/globals.css", "app/page.tsx"]);

export type MemoryFileContextMeta = {
  source: "memory" | "heuristic";
  project?: string;
  indexedNodes?: number;
  selectedFiles: number;
  totalFiles: number;
  latencyMs: number;
};

export type MemoryFileContextResult = {
  context: string;
  meta: MemoryFileContextMeta;
};

function resolveRelativePath(outputDir: string, filePath: string): string | null {
  if (!filePath) return null;
  if (filePath.startsWith(outputDir)) {
    return relative(outputDir, filePath).replace(/\\/g, "/");
  }
  return filePath.replace(/\\/g, "/");
}

function rankPaths(paths: Iterable<string>, tokens: string[]): string[] {
  const score = (path: string) => {
    const lower = path.toLowerCase();
    let s = 0;
    if (ALWAYS_INCLUDE.has(path)) s += 100;
    for (const token of tokens) {
      if (lower.includes(token)) s += 10;
    }
    if (lower.startsWith("app/") || lower.startsWith("components/")) s += 1;
    return s;
  };

  return [...new Set(paths)].sort((a, b) => score(b) - score(a) || a.localeCompare(b));
}

function formatContext(outputDir: string, selectedPaths: string[], allPaths: string[]): string {
  if (selectedPaths.length === 0) return "(no source files yet)";

  const bodies: string[] = [];
  let bytes = 0;

  for (const path of selectedPaths) {
    let content: string;
    try {
      content = readFileSync(join(outputDir, path), "utf8");
    } catch {
      continue;
    }
    const chunk = `--- ${path} ---\n${content}`;
    if (bytes + chunk.length > CONTEXT_BYTE_LIMIT && bodies.length > 3) break;
    bodies.push(chunk);
    bytes += chunk.length;
  }

  return `All project files:\n${allPaths.join("\n")}\n\nFile contents (${bodies.length} memory-selected):\n\n${bodies.join("\n\n")}`;
}

export async function gatherMemoryFileContext(
  outputDir: string,
  prompt: string,
): Promise<MemoryFileContextResult> {
  const started = performance.now();
  const entries = listGeneratedFiles(outputDir).filter(
    (f) =>
      /\.(tsx?|css)$/.test(f.path) &&
      !f.path.includes("node_modules") &&
      !f.path.endsWith(".d.ts"),
  );
  const allPaths = entries.map((e) => e.path);
  const tokens = promptTokens(prompt.toLowerCase());

  if (!isMemoryEnabled()) {
    return {
      context: gatherHeuristicFileContext(outputDir, prompt),
      meta: {
        source: "heuristic",
        selectedFiles: 0,
        totalFiles: allPaths.length,
        latencyMs: Math.round(performance.now() - started),
      },
    };
  }

  try {
    const index = indexRepository(outputDir, { mode: "fast" });
    const selected = new Set<string>(ALWAYS_INCLUDE);

    const graph = searchGraphSemantic(index.project, tokens, 12);
    for (const hit of graph.results) {
      const rel = hit.file_path ? resolveRelativePath(outputDir, hit.file_path) : null;
      if (rel && /\.(tsx?|css)$/.test(rel)) selected.add(rel);
    }

    for (const token of tokens.slice(0, 6)) {
      const code = searchCodePattern(index.project, token, 6);
      for (const hit of code.results) {
        if (!hit.file) continue;
        const rel = hit.file.includes("/") ? hit.file : hit.file;
        if (allPaths.includes(rel)) selected.add(rel);
        else {
          const match = allPaths.find((p) => p.endsWith(`/${rel}`) || p === rel);
          if (match) selected.add(match);
        }
      }
    }

    const ranked = rankPaths(selected, tokens);
    const context = formatContext(outputDir, ranked, allPaths);

    return {
      context,
      meta: {
        source: "memory",
        project: index.project,
        indexedNodes: index.nodes,
        selectedFiles: ranked.length,
        totalFiles: allPaths.length,
        latencyMs: Math.round(performance.now() - started),
      },
    };
  } catch (err) {
    console.warn("[memory] file context fallback:", err instanceof Error ? err.message : err);
    return {
      context: gatherHeuristicFileContext(outputDir, prompt),
      meta: {
        source: "heuristic",
        selectedFiles: 0,
        totalFiles: allPaths.length,
        latencyMs: Math.round(performance.now() - started),
      },
    };
  }
}

export function indexProjectSources(outputDir: string): void {
  if (!isMemoryEnabled()) return;
  try {
    const index = indexRepository(outputDir, { mode: "fast" });
    console.log(`[memory] indexed ${index.project} (${index.nodes ?? 0} nodes)`);
  } catch (err) {
    console.warn("[memory] index skipped:", err instanceof Error ? err.message : err);
  }
}
