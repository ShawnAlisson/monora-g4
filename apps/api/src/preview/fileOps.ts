import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pageFilePath } from "@monora/codegen";

export type PageRoute = { path: string; title: string; file: string };

const SKIP = new Set(["node_modules", ".next", ".git", "steps"]);

function titleFromPath(path: string): string {
  if (path === "/") return "Home";
  const slug = path.replace(/^\//, "").replace(/-/g, " ");
  return slug.replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Discover app routes from generated Next.js app directory. */
export function listPageRoutes(outputDir: string): PageRoute[] {
  const appDir = join(outputDir, "app");
  if (!existsSync(appDir)) return [];

  const routes: PageRoute[] = [];

  function walk(dir: string, urlPath: string) {
    const pageFile = join(dir, "page.tsx");
    if (existsSync(pageFile)) {
      const rel = pageFile.slice(outputDir.length + 1);
      const title = readPageTitle(pageFile) ?? titleFromPath(urlPath);
      routes.push({ path: urlPath || "/", title, file: rel });
    }
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith("_")) continue;
      if (entry.name === "api") continue;
      walk(join(dir, entry.name), `${urlPath}/${entry.name}`.replace("//", "/"));
    }
  }

  walk(appDir, "");
  return routes.sort((a, b) => a.path.localeCompare(b.path));
}

function readPageTitle(pageFile: string): string | null {
  const src = readFileSync(pageFile, "utf8");
  const hero = src.match(/<h1[^>]*>([^<]+)<\/h1>/);
  if (hero?.[1]) return hero[1].replace(/&amp;/g, "&").replace(/&#39;/g, "'").trim();
  return null;
}

/** Read site name from home page navbar brand link. */
export function readSiteName(outputDir: string): string {
  const home = join(outputDir, "app/page.tsx");
  if (!existsSync(home)) return "My App";
  const src = readFileSync(home, "utf8");
  const brand = src.match(/<Link href="\/" className="text-xl font-bold[^"]*">([^<]+)<\/Link>/);
  if (brand?.[1]) return brand[1].replace(/&amp;/g, "&").trim();
  return "My App";
}

function escJsx(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Update navbar links in every page file — never touches hero or other content. */
export function syncNavbarLinks(outputDir: string, pages: PageRoute[]): void {
  if (pages.length === 0) return;

  const linkLines = pages
    .map(
      (p) =>
        `    <Link href="${escJsx(p.path)}" className="text-sm font-medium text-muted-foreground hover:text-primary transition-colors">${escJsx(p.title)}</Link>`,
    )
    .join("\n");

  for (const route of pages) {
    const fullPath = join(outputDir, route.file);
    if (!existsSync(fullPath)) continue;
    let src = readFileSync(fullPath, "utf8");
    if (!src.includes('<nav className="flex items-center gap-4">')) continue;

    src = src.replace(
      /(<nav className="flex items-center gap-4">)([\s\S]*?)(<\/nav>)/,
      (_, open, _inner, close) => {
        const themeToggle = _inner.includes("ThemeToggle") ? "\n    <ThemeToggle />" : "";
        return `${open}\n${linkLines}${themeToggle}\n${close}`;
      },
    );
    writeFileSync(fullPath, src, "utf8");
  }
}

export function writePageFile(outputDir: string, pagePath: string, content: string): void {
  const rel = pageFilePath(pagePath);
  const full = join(outputDir, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
}

/** Create placeholder pages for internal nav links that don't have a route yet. */
export function ensureLinkedPages(outputDir: string): string[] {
  const created: string[] = [];
  const appDir = join(outputDir, "app");
  if (!existsSync(appDir)) return created;

  const hrefRe = /href="(\/[^"#?]*)"/g;
  const needed = new Set<string>();

  function scanFile(filePath: string) {
    let src: string;
    try {
      src = readFileSync(filePath, "utf8");
    } catch {
      return;
    }
    for (const match of src.matchAll(hrefRe)) {
      const path = match[1];
      if (path && path !== "/") needed.add(path);
    }
  }

  function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "api" || entry.name.startsWith("_")) continue;
        walk(full);
      } else if (entry.name.endsWith(".tsx") || entry.name.endsWith(".jsx")) {
        scanFile(full);
      }
    }
  }

  walk(appDir);

  for (const path of needed) {
    const rel = pageFilePath(path);
    const full = join(outputDir, rel);
    if (existsSync(full)) continue;

    const title = titleFromPath(path);
    writePageFile(
      outputDir,
      path,
      `import Link from "next/link";

export default function Page() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-16">
      <h1 className="text-3xl font-bold tracking-tight">${title.replace(/"/g, '\\"')}</h1>
      <p className="mt-4 text-muted-foreground">This page is ready to customize.</p>
      <Link href="/" className="mt-8 inline-block text-sm font-medium text-primary hover:underline">
        ← Back home
      </Link>
    </main>
  );
}
`,
    );
    created.push(rel);
    console.log(`[fileOps] stub page for linked route ${path} → ${rel}`);
  }

  return created;
}

export function copySnapshotDir(fromDir: string, toDir: string): void {
  mkdirSync(toDir, { recursive: true });
  for (const entry of readdirSync(fromDir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const src = join(fromDir, entry.name);
    const dest = join(toDir, entry.name);
    if (entry.isDirectory()) {
      cpSync(src, dest, { recursive: true });
    } else {
      cpSync(src, dest);
    }
  }
}

export function siteFilesExist(outputDir: string): boolean {
  return existsSync(join(outputDir, "app/page.tsx"));
}
