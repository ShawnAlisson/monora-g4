import type { Change } from "@monora/core";

const LIGHTWEIGHT_THEME_KEYS = new Set(["primary", "background", "text", "font", "radius"]);

/** Pure color/text tweaks — safe to apply without a full production build. */
export function changesAreLightweight(changes: Change[]): boolean {
  return (
    changes.length > 0 &&
    changes.every((c) => {
      if (c.type === "setTheme") {
        const keys = Object.keys(c.theme ?? {});
        return keys.length > 0 && keys.every((k) => LIGHTWEIGHT_THEME_KEYS.has(k));
      }
      if (c.type === "setName") return changes.length === 1;
      return false;
    })
  );
}
