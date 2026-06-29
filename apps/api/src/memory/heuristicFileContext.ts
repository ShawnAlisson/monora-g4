import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listGeneratedFiles } from "../preview/listFiles.js";
import { promptTokens } from "./promptTokens.js";

const CONTEXT_BYTE_LIMIT = 96_000;
const ALWAYS_INCLUDE = new Set(["app/layout.tsx", "app/globals.css", "app/page.tsx"]);

function fileRelevance(path: string, tokens: string[]): number {
  const lower = path.toLowerCase();
  let score = 0;
  if (ALWAYS_INCLUDE.has(path)) score += 100;
  for (const token of tokens) {
    if (lower.includes(token)) score += 10;
  }
  if (/\.(tsx|ts|css)$/.test(path) && (lower.startsWith("app/") || lower.startsWith("components/"))) {
    score += 1;
  }
  return score;
}

export function gatherHeuristicFileContext(outputDir: string, prompt: string): string {
  const entries = listGeneratedFiles(outputDir).filter(
    (f) =>
      /\.(tsx?|css)$/.test(f.path) &&
      !f.path.includes("node_modules") &&
      !f.path.endsWith(".d.ts"),
  );

  const tokens = promptTokens(prompt.toLowerCase());
  const ranked = entries
    .map((e) => ({ ...e, score: fileRelevance(e.path, tokens) }))
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));

  const selected: typeof ranked = [];
  let bytes = 0;

  for (const entry of ranked) {
    if (entry.score < 1 && bytes > 0) continue;
    const full = join(outputDir, entry.path);
    let content: string;
    try {
      content = readFileSync(full, "utf8");
    } catch {
      continue;
    }
    const chunk = `--- ${entry.path} ---\n${content}\n`;
    if (bytes + chunk.length > CONTEXT_BYTE_LIMIT && selected.length > 3) break;
    selected.push(entry);
    bytes += chunk.length;
  }

  if (selected.length === 0) return "(no source files yet)";

  const pathsOnly = entries.map((e) => e.path).join("\n");
  const bodies = selected
    .map((e) => {
      const content = readFileSync(join(outputDir, e.path), "utf8");
      return `--- ${e.path} ---\n${content}`;
    })
    .join("\n\n");

  return `All project files:\n${pathsOnly}\n\nFile contents (${selected.length} most relevant):\n\n${bodies}`;
}
