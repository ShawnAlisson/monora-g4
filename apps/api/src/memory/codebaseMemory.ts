import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

export type MemoryIndexResult = {
  project: string;
  status: string;
  nodes?: number;
  edges?: number;
};

export type MemoryGraphHit = {
  name?: string;
  qualified_name?: string;
  label?: string;
  file_path?: string;
  file?: string;
};

export type MemoryCodeHit = {
  file?: string;
  node?: string;
  start_line?: number;
  end_line?: number;
};

let binaryPath: string | null | undefined;
let enabledCache: boolean | undefined;

function resolveBinaryPath(): string | null {
  if (binaryPath !== undefined) return binaryPath;

  const envPath = process.env.CODEBASE_MEMORY_MCP_PATH?.trim();
  if (envPath && existsSync(envPath)) {
    binaryPath = envPath;
    return binaryPath;
  }

  try {
    const pkgEntry = require.resolve("codebase-memory-mcp/package.json");
    const candidate = join(dirname(pkgEntry), "bin", process.platform === "win32" ? "codebase-memory-mcp.exe" : "codebase-memory-mcp");
    if (existsSync(candidate)) {
      binaryPath = candidate;
      return binaryPath;
    }
  } catch {
    /* package not installed */
  }

  binaryPath = null;
  return binaryPath;
}

export function isMemoryEnabled(): boolean {
  if (enabledCache !== undefined) return enabledCache;
  const flag = process.env.CODEBASE_MEMORY_ENABLED?.trim().toLowerCase();
  if (flag === "0" || flag === "false" || flag === "off") {
    enabledCache = false;
    return false;
  }
  enabledCache = resolveBinaryPath() != null;
  return enabledCache;
}

export function getMemoryStatus(): {
  enabled: boolean;
  binaryFound: boolean;
  binaryPath: string | null;
} {
  const path = resolveBinaryPath();
  return {
    enabled: isMemoryEnabled(),
    binaryFound: path != null,
    binaryPath: path,
  };
}

function parseCliJson(stdout: string): unknown {
  const lines = stdout
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("{") || l.startsWith("["));

  if (lines.length === 0) {
    throw new Error(stdout.trim() || "Empty MCP CLI response");
  }

  return JSON.parse(lines[lines.length - 1]!) as unknown;
}

export function runMemoryCli<T = unknown>(tool: string, payload: Record<string, unknown>): T {
  const bin = resolveBinaryPath();
  if (!bin) throw new Error("codebase-memory-mcp binary not found");

  const result = spawnSync(bin, ["cli", tool, JSON.stringify(payload)], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });

  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";

  if (result.error) {
    throw new Error(result.error.message);
  }

  if (result.status !== 0) {
    throw new Error(stderr.trim() || stdout.trim() || `MCP CLI ${tool} failed`);
  }

  try {
    return parseCliJson(stdout) as T;
  } catch (err) {
    const hint = stderr.split("\n").find((l) => l && !l.startsWith("level="));
    throw new Error(hint?.trim() || (err instanceof Error ? err.message : String(err)));
  }
}

export function indexRepository(
  repoPath: string,
  opts?: { mode?: "fast" | "full" },
): MemoryIndexResult {
  const data = runMemoryCli<MemoryIndexResult>("index_repository", {
    repo_path: repoPath,
    mode: opts?.mode ?? "fast",
  });

  if (data.status === "error") {
    throw new Error(data.project ? `Index failed for ${data.project}` : "Index failed");
  }

  return data;
}

export function searchGraphSemantic(
  project: string,
  keywords: string[],
  limit = 12,
): { results: MemoryGraphHit[] } {
  const semantic = keywords.filter((k) => k.length > 2).slice(0, 10);
  if (semantic.length === 0) return { results: [] };

  const data = runMemoryCli<{ results?: MemoryGraphHit[] }>("search_graph", {
    project,
    semantic_query: semantic,
    limit,
  });

  return { results: data.results ?? [] };
}

export function searchCodePattern(
  project: string,
  pattern: string,
  limit = 8,
): { results: MemoryCodeHit[] } {
  const data = runMemoryCli<{ results?: MemoryCodeHit[] }>("search_code", {
    project,
    pattern,
    limit,
  });

  return { results: data.results ?? [] };
}

export function getCodeSnippet(project: string, name: string): { source?: string; file_path?: string } | null {
  try {
    return runMemoryCli<{ source?: string; file_path?: string }>("get_code_snippet", {
      project,
      name,
    });
  } catch {
    return null;
  }
}
