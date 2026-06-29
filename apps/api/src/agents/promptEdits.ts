import type { AppBlueprint, AppModel, Change, ComponentType } from "@monora/core";
import { navbarSyncChanges } from "@monora/gate";
import { analyzePrompt } from "./promptAnalyzer.js";
import { blueprintToChanges } from "./blueprintToChanges.js";

const COLOR_WORDS: Record<string, string> = {
  red: "#dc2626",
  crimson: "#be123c",
  green: "#16a34a",
  emerald: "#059669",
  blue: "#2563eb",
  navy: "#1e3a8a",
  purple: "#7c3aed",
  violet: "#6d28d9",
  orange: "#ea580c",
  amber: "#d97706",
  yellow: "#ca8a04",
  pink: "#db2777",
  teal: "#0d9488",
  cyan: "#0891b2",
  black: "#171717",
  white: "#fafafa",
  gray: "#6b7280",
  grey: "#6b7280",
};

export type EditIntent =
  | { kind: "rename"; name: string }
  | { kind: "recolor"; primary: string }
  | { kind: "addPage"; title: string; path: string }
  | { kind: "syncNavbar" }
  | { kind: "darkMode" }
  | { kind: "full" };

const ADD_PAGE_RE = /\b(?:add|create|make|build)\s+(?:a\s+)?(?:new\s+)?page\b/i;
const ADD_TO_NAVBAR_RE = /\badd\s+["']?([^"'.!?]+?)["']?\s+to\s+(?:the\s+)?(?:nav(?:bar)?|navigation|menu)\b/i;
const CREATE_NAMED_PAGE_RE =
  /\b(?:create|make|build)\s+(?:a\s+(?:new\s+)?)?["']?([^"'.!?]+?)["']?\s+page\b/i;
const DARK_MODE_RE =
  /\b(dark\s*mode|dark\s*\/\s*light|light\s*\/\s*dark|theme\s*toggle|theme\s*switcher|add\s+dark|enable\s+dark)\b/i;

const FULL_REBUILD_RE =
  /\b(rebuild|start over|from scratch|scratch|remake|redo everything|new app)\b/i;

const RENAME_RE =
  /\b(change|rename|update|set)\s+(?:the\s+)?(?:(?:site|app|page|store|shop)\s+)?name\b|\bcall\s+it\b|\bname\s+(?:it|this)\b/i;

const RECOLOR_RE =
  /\b(change|make|set|switch|turn|update|use)\s+(?:the\s+)?(?:(?:theme|primary|accent)\s+)?colou?r\b|\bcolou?r\s+(?:of|to)\b|\bmake\s+it\s+(?:red|green|blue|purple|orange|pink|teal|black|white|gray|grey|navy|crimson|emerald|amber|yellow|cyan|violet)\b|\b(?:red|green|blue|purple|orange|pink|teal|navy|crimson|emerald|amber|yellow|cyan|violet)\s+(?:theme|accent|buttons?|header|sidebar|background)\b/i;

const COLOR_CHANGE_RE =
  /\b(change|make|set|switch|turn|update|use)\b[\s\S]{0,40}\b(colou?r|colour|hue|shade)\b|\b(colou?r|colour)\b[\s\S]{0,40}\b(to|of)\b/i;

export function parseColorFromPrompt(prompt: string): string | null {
  const hex = prompt.match(/#([0-9a-fA-F]{6})\b/);
  if (hex) return `#${hex[1]}`;

  const toNamed = prompt.match(
    /\b(?:colou?r|color)\s+(?:to\s+)?(red|green|blue|purple|orange|pink|teal|black|white|gray|grey|navy|crimson|emerald|amber|yellow|cyan|violet)\b/i,
  );
  if (toNamed) return COLOR_WORDS[toNamed[1]!.toLowerCase()] ?? null;

  const makeIt = prompt.match(
    /\bmake\s+(?:it|the\s+(?:site|app|header|buttons?|sidebar|theme))?\s*(red|green|blue|purple|orange|pink|teal|black|white|gray|grey|navy|crimson|emerald|amber|yellow|cyan|violet)\b/i,
  );
  if (makeIt) return COLOR_WORDS[makeIt[1]!.toLowerCase()] ?? null;

  const useColor = prompt.match(
    /\buse\s+(red|green|blue|purple|orange|pink|teal|black|white|gray|grey|navy|crimson|emerald|amber|yellow|cyan|violet)\b/i,
  );
  if (useColor) return COLOR_WORDS[useColor[1]!.toLowerCase()] ?? null;

  const namedTheme = prompt.match(
    /\b(red|green|blue|purple|orange|pink|teal|black|white|gray|grey|navy|crimson|emerald|amber|yellow|cyan|violet)\s+(?:theme|color scheme|palette)\b/i,
  );
  if (namedTheme) return COLOR_WORDS[namedTheme[1]!.toLowerCase()] ?? null;

  const changeTo = prompt.match(
    /\bchange\s+(?:the\s+)?colou?r\s+to\s+(red|green|blue|purple|orange|pink|teal|black|white|gray|grey|navy|crimson|emerald|amber|yellow|cyan|violet)\b/i,
  );
  if (changeTo) return COLOR_WORDS[changeTo[1]!.toLowerCase()] ?? null;

  return null;
}

function slugifyPath(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  if (!slug || slug === "home") return "/";
  return `/${slug}`;
}

export function extractAddPageTarget(prompt: string): { title: string; path: string } | null {
  const patterns = [
    /\badd\s+(?:a\s+)?(?:new\s+)?([a-z][\w\s]{2,40}?)\s+page\b/i,
    /\badd\s+page\s+["']([^"']+)["']/i,
    /\badd\s+page\s+([A-Za-z][A-Za-z0-9\s-]{1,40})\s*$/i,
    /\badd\s+(?:a\s+)?(?:new\s+)?page\s+([A-Za-z][A-Za-z0-9\s-]{1,40})\s*$/i,
    /\badd\s+(?:a\s+)?(?:new\s+)?["']([^"']+)["']\s+page\b/i,
    /\badd\s+(?:a\s+)?(?:new\s+)?page\s+(?:called|named|for)\s+["']?([^"'.!?\n]+?)["']?\s*$/i,
    /\bnew\s+page\s+(?:called|named|for)\s+["']?([^"'.!?\n]+?)["']?\s*$/i,
    /\b(?:create|make|build)\s+(?:a\s+)?(?:new\s+)?["']?([^"'.!?]+?)["']?\s+page\b/i,
    /\b(?:create|make|build)\s+(?:a\s+)?(?:new\s+)?page\s+(?:called|named|for)\s+["']?([^"'.!?\n]+?)["']?\s*$/i,
  ];

  for (const pattern of patterns) {
    const match = prompt.match(pattern);
    let title = match?.[1]?.trim();
    if (!title || title.length < 2) continue;
    title = cleanPageTitle(title);
    if (title.length >= 2) {
      return { title: capitalize(title), path: slugifyPath(title) };
    }
  }

  return null;
}

function cleanPageTitle(raw: string): string {
  return raw
    .replace(/\s+and\s+add\b.*$/i, "")
    .replace(/\s+to\s+(?:the\s+)?(?:nav(?:bar)?|navigation|menu)\b.*$/i, "")
    .replace(/\s+page$/i, "")
    .trim();
}

function capitalize(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export function extractRenameTarget(prompt: string, currentName: string): string | null {
  const patterns = [
    /(?:rename|change)\s+(?:the\s+)?(?:site|app|store|shop)\s+(?:name\s+)?to\s+["']?([^"'.!?]+?)["']?\s*$/i,
    /(?:rename|change)\s+(?:the\s+)?name\s+(?:of\s+(?:the\s+)?(?:site|app|store|shop)\s+)?to\s+["']?([^"'.!?]+?)["']?\s*$/i,
    /(?:name\s+(?:it|this|the\s+site))\s+["']?([^"'.!?]+?)["']?\s*$/i,
    /call\s+(?:it|the\s+(?:site|app|store|shop))\s+["']?([^"'.!?]+?)["']?\s*$/i,
    /\bto\s+["']([^"']+)["']/i,
    /\bto\s+([A-Z][A-Za-z0-9][A-Za-z0-9\s-]{1,28})\s*$/i,
  ];

  for (const pattern of patterns) {
    const match = prompt.match(pattern);
    const candidate = match?.[1]?.trim();
    if (candidate && candidate.toLowerCase() !== currentName.toLowerCase()) {
      return capitalize(candidate);
    }
  }

  const quoted = prompt.match(/["']([^"']{2,40})["']/);
  if (quoted) return capitalize(quoted[1]!);

  return null;
}

export function isColorChangePrompt(prompt: string): boolean {
  return COLOR_CHANGE_RE.test(prompt) || RECOLOR_RE.test(prompt) || parseColorFromPrompt(prompt) !== null;
}

export function detectEditIntent(prompt: string, model: AppModel, _opts?: { fromStep?: number }): EditIntent {
  if (FULL_REBUILD_RE.test(prompt)) {
    return { kind: "full" };
  }

  const addToNav = prompt.match(ADD_TO_NAVBAR_RE);
  if (addToNav) {
    const title = capitalize(addToNav[1]!.trim());
    const existing = model.pages.find(
      (p) => p.title.toLowerCase() === title.toLowerCase() || p.path === slugifyPath(title),
    );
    if (existing) return { kind: "syncNavbar" };
    return { kind: "addPage", title, path: slugifyPath(title) };
  }

  if (ADD_PAGE_RE.test(prompt) || CREATE_NAMED_PAGE_RE.test(prompt)) {
    const page =
      extractAddPageTarget(prompt) ??
      (() => {
        const match = prompt.match(CREATE_NAMED_PAGE_RE);
        const title = match?.[1]?.trim();
        return title && title.length >= 2 ? { title: capitalize(title), path: slugifyPath(title) } : null;
      })();
    if (page && !model.pages.some((p) => p.path === page.path || p.title.toLowerCase() === page.title.toLowerCase())) {
      return { kind: "addPage", title: page.title, path: page.path };
    }
  }

  if (DARK_MODE_RE.test(prompt) && !model.theme.darkMode) {
    return { kind: "darkMode" };
  }

  const color = parseColorFromPrompt(prompt);
  if (color && RECOLOR_RE.test(prompt)) {
    return { kind: "recolor", primary: color };
  }

  if (RENAME_RE.test(prompt)) {
    const name = extractRenameTarget(prompt, model.name);
    if (name) return { kind: "rename", name };
  }

  if (color) {
    return { kind: "recolor", primary: color };
  }

  return { kind: "full" };
}

function nodesByType(model: AppModel, type: ComponentType): string[] {
  return Object.values(model.components)
    .filter((node) => node.type === type)
    .map((node) => node.id);
}

export function changesFromEditIntent(intent: EditIntent, model: AppModel): Change[] {
  switch (intent.kind) {
    case "recolor":
      return [{ type: "setTheme", theme: { primary: intent.primary } }];

    case "darkMode":
      return [{ type: "setTheme", theme: { darkMode: true } }];

    case "rename": {
      if (intent.name === model.name) return [];
      const changes: Change[] = [{ type: "setName", name: intent.name }];
      const oldName = model.name;

      for (const id of nodesByType(model, "Navbar")) {
        changes.push({ type: "setProp", nodeId: id, key: "title", value: intent.name });
      }
      for (const id of nodesByType(model, "Footer")) {
        changes.push({ type: "setProp", nodeId: id, key: "title", value: intent.name });
        const tagline = model.components[id]?.props.tagline;
        if (typeof tagline === "string" && tagline.includes(oldName)) {
          changes.push({
            type: "setProp",
            nodeId: id,
            key: "tagline",
            value: tagline.replaceAll(oldName, intent.name),
          });
        }
      }
      for (const id of nodesByType(model, "Hero")) {
        const headline = String(model.components[id]?.props.headline ?? "");
        const nextHeadline = headline.includes(oldName)
          ? headline.replaceAll(oldName, intent.name)
          : intent.name;
        changes.push({ type: "setProp", nodeId: id, key: "headline", value: nextHeadline });
      }
      return changes;
    }

    case "addPage": {
      if (model.pages.some((p) => p.path === intent.path)) return [];
      const analyzed = analyzePrompt(intent.title);
      const blueprint: AppBlueprint = {
        pages: [
          {
            path: intent.path,
            title: intent.title,
            sections: analyzed.sections.slice(0, 4).map((s) => s.name),
          },
        ],
        data: [],
        routes: [],
        theme: {
          primary: model.theme.primary,
          font: model.theme.font,
          radius: model.theme.radius,
          background: model.theme.background,
          text: model.theme.text,
        },
      };
      return blueprintToChanges(blueprint, model, undefined, `add page ${intent.title}`, analyzed);
    }

    case "syncNavbar":
      return navbarSyncChanges(model);

    case "full":
      return [];
  }
}

export function editStepLabel(intent: EditIntent, prompt: string, model: AppModel): string {
  switch (intent.kind) {
    case "recolor":
      return `Theme → ${intent.primary}`;
    case "rename": {
      if (intent.name !== model.name) return `Renamed to ${intent.name}`;
      return prompt.slice(0, 40) || "Edit";
    }
    case "addPage":
      return `Added ${intent.title} page`;
    case "syncNavbar":
      return "Updated navigation";
    case "darkMode":
      return "Dark mode enabled";
    case "full":
      return "Updated app";
  }
}

export function isThemeOnlyEdit(intent: EditIntent): boolean {
  return intent.kind === "darkMode";
}

/** @deprecated Use isThemeOnlyEdit — structural edits go through Vision → Architect → Builder */
export function shouldUseEditPipeline(
  model: AppModel,
  prompt: string,
  fromStep?: number,
): boolean {
  if (model.pages.length === 0) return false;
  return isThemeOnlyEdit(detectEditIntent(prompt, model, { fromStep }));
}
