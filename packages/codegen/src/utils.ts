export function escJs(value: unknown): string {
  return JSON.stringify(String(value ?? ""));
}

export function escJsx(value: unknown): string {
  const s = String(value ?? "");
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function slugFromPath(path: string): string {
  if (path === "/" || path === "") return "home";
  return path.replace(/^\//, "").replace(/\//g, "-") || "home";
}

export function pageFilePath(path: string): string {
  if (path === "/" || path === "") return "app/page.tsx";
  const slug = path.replace(/^\//, "");
  return `app/${slug}/page.tsx`;
}
