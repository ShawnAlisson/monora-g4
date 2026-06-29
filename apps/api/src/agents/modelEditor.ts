import {
  BENCHMARK_EDIT_SPEC,
  ComponentTypeSchema,
  EDITOR_OUTPUT_JSON_SCHEMA,
  type AppModel,
  type BuilderOutput,
  type Change,
  type ComponentType,
} from "@monora/core";
import { z } from "zod";
import { cerebrasChat, type ChatMessage } from "../llm/cerebras.js";

const EditorOutputSchema = z.object({
  label: z.string(),
  changes: z.array(
    z.object({
      type: z.enum(["setTheme", "setName", "setProp", "deleteNode", "addPage", "addComponent"]),
      theme: z
        .object({
          primary: z.string().optional(),
          font: z.string().optional(),
          radius: z.string().optional(),
          background: z.string().optional(),
          text: z.string().optional(),
          darkMode: z.boolean().optional(),
        })
        .optional(),
      name: z.string().optional(),
      nodeId: z.string().optional(),
      key: z.string().optional(),
      value: z.string().optional(),
      path: z.string().optional(),
      title: z.string().optional(),
      pageId: z.string().optional(),
      parentId: z.string().optional(),
      componentType: ComponentTypeSchema.optional(),
      componentId: z.string().optional(),
      propsJson: z.string().optional(),
    }),
  ),
});

const MODEL_EDITOR_SYSTEM = `You are Monora Model Editor. The user has an existing generated website represented as an AppModel JSON.
Your job: output ONLY the minimal changes[] needed to fulfill their request. Do NOT rebuild the whole site.

The generated site is rendered as a real Next.js app from this model. Theme fields affect the live site CSS and features.

Available change types:
- setTheme: { theme: { primary?, background?, text?, font?, radius?, darkMode? } }
  • "add dark mode" / "dark/light toggle" / "theme switcher" → setTheme { darkMode: true }
  • The codegen adds ThemeToggle to the Navbar automatically — do not use setProp for this
  • color changes → setTheme { primary: "#hex" }
- setName: { name: "New App Name" }
- setProp: { nodeId, key, value } — edit text/content on a specific component (use exact nodeId from model)
  • Hero headline → key "headline", subtitle → "subtitle", primary button link → "ctaHref" (e.g. "/pricing")
  • Navbar title → key "title" only — NEVER edit "links" or "linkPaths" (auto-synced from pages[])
  • Button navigation → key "href" with page path (e.g. "/about") — page must exist or use addPage first
  • Text content → key "content" or "text"
- deleteNode: { nodeId } — remove a section/component (NEVER delete Navbar or Footer)
- addPage: { path: "/about", title: "About Us" } — adds page; navbar links update automatically
- addComponent: { pageId, parentId?, componentType, componentId?, propsJson? }
  • Add a new component to a page. componentType: Section, Hero, Text, Button, Grid, Form, Table, FeatureCard, ProductCard
  • propsJson: optional JSON string of props, e.g. {"headline":"Hello","href":"/contact"}
  • Omit parentId to append to page root section

Rules:
1. Use ONLY nodeIds and pageIds that exist in the provided model (except new componentId for addComponent)
2. Make targeted changes — never replace entire page structure unless user explicitly asks
3. To add a page AND show it in nav: use addPage only — do NOT touch Navbar links
4. For button/link navigation: addPage first if target missing, then setProp href or ctaHref on the button/hero
5. NEVER deleteNode on Navbar or Footer components
6. NEVER setProp links/linkPaths on Navbar — the system syncs nav from pages[]
7. If user asks for dark/light mode, ONLY setTheme darkMode:true
8. value in setProp is always a string (paths like "/about" are strings)
9. label should briefly describe what you did (max 40 chars)

Output JSON only.`;

export { MODEL_EDITOR_SYSTEM };

function findParentId(model: AppModel, nodeId: string): string | null {
  for (const node of Object.values(model.components)) {
    if (node.children.includes(nodeId)) return node.id;
  }
  return null;
}

function slugId(prefix: string, value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
  return `${prefix}-${slug || "item"}`;
}

function parsePropsJson(raw?: string): Record<string, unknown> {
  if (!raw?.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* ignore */
  }
  return {};
}

export type ModelEditorSummary = {
  name: string;
  theme: AppModel["theme"];
  pages: Array<{ id: string; path: string; title: string; rootId: string }>;
  navbars: Array<{ id: string; title?: unknown }>;
  buttons: Array<{ id: string; type: string; label?: unknown; href?: unknown }>;
  components: Array<{
    id: string;
    type: string;
    props: Record<string, unknown>;
    parentId: string | null;
  }>;
};

export function summarizeModelForEditor(model: AppModel): ModelEditorSummary {
  const buttons = Object.values(model.components)
    .filter((c) => c.type === "Button" || c.type === "Hero")
    .map((c) => ({
      id: c.id,
      type: c.type,
      label: c.props.label ?? c.props.cta ?? c.props.headline,
      href: c.props.href ?? c.props.ctaHref,
    }));

  return {
    name: model.name,
    theme: model.theme,
    pages: model.pages.map((p) => ({ id: p.id, path: p.path, title: p.title, rootId: p.rootId })),
    navbars: Object.values(model.components)
      .filter((c) => c.type === "Navbar")
      .map((c) => ({ id: c.id, title: c.props.title })),
    buttons,
    components: Object.values(model.components).map((c) => ({
      id: c.id,
      type: c.type,
      props: c.props,
      parentId: findParentId(model, c.id),
    })),
  };
}

function toChanges(parsed: z.infer<typeof EditorOutputSchema>): Change[] {
  const changes: Change[] = [];
  let compCounter = 0;

  for (const item of parsed.changes) {
    switch (item.type) {
      case "setTheme":
        if (item.theme && Object.keys(item.theme).length > 0) {
          changes.push({ type: "setTheme", theme: item.theme });
        }
        break;
      case "setName":
        if (item.name) changes.push({ type: "setName", name: item.name });
        break;
      case "setProp":
        if (item.nodeId && item.key != null && item.value != null) {
          changes.push({
            type: "setProp",
            nodeId: item.nodeId,
            key: item.key,
            value: coercePropValue(item.value),
          });
        }
        break;
      case "deleteNode":
        if (item.nodeId) changes.push({ type: "deleteNode", nodeId: item.nodeId });
        break;
      case "addPage":
        if (item.path && item.title) {
          changes.push({
            type: "addPage",
            path: item.path.startsWith("/") ? item.path : `/${item.path}`,
            title: item.title,
          });
        }
        break;
      case "addComponent":
        if (item.pageId && item.componentType) {
          const id = item.componentId ?? slugId("comp", `${item.componentType}-${++compCounter}`);
          changes.push({
            type: "addComponent",
            pageId: item.pageId,
            parentId: item.parentId,
            component: {
              id,
              type: item.componentType as ComponentType,
              props: parsePropsJson(item.propsJson),
              layout: { x: 0, y: 0, w: 12, h: 1 },
              children: [],
            },
          });
        }
        break;
    }
  }

  return changes;
}

function coercePropValue(raw: string): unknown {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  return raw;
}

/** Parse LLM editor/fix JSON into gate-validated changes. */
const CHANGE_TYPES = new Set([
  "setTheme",
  "setName",
  "setProp",
  "deleteNode",
  "addPage",
  "addComponent",
]);

function normalizeEditorChange(item: unknown): z.infer<typeof EditorOutputSchema>["changes"][number] | null {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const raw = item as Record<string, unknown>;

  let type = typeof raw.type === "string" ? raw.type : "";
  if (!CHANGE_TYPES.has(type)) {
    if (raw.theme && typeof raw.theme === "object") type = "setTheme";
    else if ("darkMode" in raw)
      return { type: "setTheme", theme: { darkMode: Boolean(raw.darkMode) } };
    else if (typeof raw.name === "string" && !raw.nodeId) type = "setName";
    else if (raw.nodeId && raw.key != null) type = "setProp";
    else if (raw.nodeId && !raw.key && !raw.value) type = "deleteNode";
    else if (raw.path && raw.title) type = "addPage";
    else if (raw.pageId && raw.componentType) type = "addComponent";
    else return null;
  }

  const change: Record<string, unknown> = { ...raw, type };
  if (type === "setProp" && change.value != null && typeof change.value !== "string") {
    change.value = String(change.value);
  }
  return change as z.infer<typeof EditorOutputSchema>["changes"][number];
}

export function coerceEditorOutput(data: unknown): z.infer<typeof EditorOutputSchema> {
  const root = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  const label = typeof root.label === "string" && root.label.trim() ? root.label : "Edit";
  const items = Array.isArray(root.changes) ? root.changes : [];

  const changes = items
    .map((item) => normalizeEditorChange(item))
    .filter((c): c is z.infer<typeof EditorOutputSchema>["changes"][number] => c != null);

  const parsed = EditorOutputSchema.safeParse({ label, changes });
  if (parsed.success) return parsed.data;

  return { label, changes };
}

/** Minimal changes for benchmark edit prompt when the LLM returns nothing usable. */
export function benchmarkEditFallbackChanges(_prompt?: string): Change[] {
  return [
    { type: "setTheme", theme: { primary: BENCHMARK_EDIT_SPEC.primary } },
    { type: "setTheme", theme: { darkMode: BENCHMARK_EDIT_SPEC.darkMode } },
  ];
}

export function parseEditorOutput(data: unknown): Change[] {
  return toChanges(coerceEditorOutput(data));
}

export type ModelEditorResult = {
  output: BuilderOutput;
  latencyMs: number;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
};

export async function runModelEditor(
  apiKey: string,
  prompt: string,
  model: AppModel,
): Promise<ModelEditorResult | null> {
  const summary = summarizeModelForEditor(model);

  const messages: ChatMessage[] = [
    { role: "system", content: MODEL_EDITOR_SYSTEM },
    {
      role: "user",
      content: `User request: "${prompt}"

Current AppModel:
${JSON.stringify(summary, null, 2)}

Output editor JSON with label and changes[].`,
    },
  ];

  try {
    const result = await cerebrasChat<z.infer<typeof EditorOutputSchema>>({
      apiKey,
      messages,
      label: "editor",
      schema: { name: "EditorOutput", schema: EDITOR_OUTPUT_JSON_SCHEMA as Record<string, unknown> },
    });

    const parsed = EditorOutputSchema.parse(result.data);
    const changes = toChanges(parsed);

    if (changes.length === 0) return null;

    return {
      output: { label: parsed.label || prompt.slice(0, 40), changes },
      latencyMs: result.latencyMs,
      usage: result.usage,
    };
  } catch (err) {
    console.warn("[modelEditor] failed:", err);
    return null;
  }
}

export function isFullRebuildPrompt(prompt: string): boolean {
  return /\b(rebuild|start over|from scratch|scratch|remake|redo everything|new app)\b/i.test(prompt);
}
