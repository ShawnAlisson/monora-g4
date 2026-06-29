export function promptTokens(lower: string): string[] {
  return lower
    .replace(/[^a-z0-9\s/-]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2);
}
