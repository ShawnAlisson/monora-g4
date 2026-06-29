import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "dist", "build"]);
const SKIP_FILES = new Set([".DS_Store"]);

export type GeneratedFileEntry = {
  path: string;
  size: number;
};

/** List source files under the generated Next.js app (relative paths). */
export function listGeneratedFiles(outputDir: string): GeneratedFileEntry[] {
  if (!existsSync(outputDir)) return [];

  const files: GeneratedFileEntry[] = [];

  function walk(dir: string, prefix: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(join(dir, entry.name), prefix ? `${prefix}/${entry.name}` : entry.name);
        continue;
      }
      if (SKIP_FILES.has(entry.name)) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const stat = statSync(join(dir, entry.name));
      files.push({ path: rel, size: stat.size });
    }
  }

  walk(outputDir, "");
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

export function readGeneratedFile(outputDir: string, relativePath: string): string | null {
  const safe = relativePath.replace(/\.\./g, "").replace(/^\/+/, "");
  const full = join(outputDir, safe);
  if (!existsSync(full) || statSync(full).isDirectory()) return null;
  return readFileSync(full, "utf8");
}
