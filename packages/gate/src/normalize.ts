import type { AppModel, Change, ComponentNode } from "@monora/core";
import { applyChanges } from "./apply.js";

const PROTECTED_TYPES = new Set(["Navbar", "Footer"]);

function slugId(prefix: string, value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
  return `${prefix}-${slug || "item"}`;
}

/** Keep navbar links in sync with model.pages — LLM should not manage links manually. */
export function navbarSyncChanges(model: AppModel): Change[] {
  const links = model.pages.map((p) => p.title);
  const linkPaths = Object.fromEntries(model.pages.map((p) => [p.title, p.path]));
  const changes: Change[] = [];

  for (const node of Object.values(model.components)) {
    if (node.type !== "Navbar") continue;
    changes.push({ type: "setProp", nodeId: node.id, key: "links", value: links });
    changes.push({ type: "setProp", nodeId: node.id, key: "linkPaths", value: linkPaths });
  }

  return changes;
}

function bootstrapPageChanges(model: AppModel, pageId: string): Change[] {
  const page = model.pages.find((p) => p.id === pageId);
  if (!page) return [];

  const root = model.components[page.rootId];
  if (!root || root.children.length > 0) return [];

  const heroId = slugId("hero", page.path);
  const hero: ComponentNode = {
    id: heroId,
    type: "Hero",
    props: {
      headline: page.title,
      subtitle: `Welcome to ${page.title}`,
      cta: "Get started",
    },
    layout: { x: 0, y: 0, w: 12, h: 1 },
    children: [],
  };

  return [{ type: "addComponent", pageId, parentId: page.rootId, component: hero }];
}

/** Drop destructive edits on structural chrome the user rarely wants removed. */
export function filterProtectedDeletes(changes: Change[], model: AppModel, prompt: string): Change[] {
  const allowRemove =
    /\b(remove|delete|hide)\s+(?:the\s+)?(?:navbar|nav bar|footer|navigation)\b/i.test(prompt);
  if (allowRemove) return changes;

  const protectedIds = new Set(
    Object.values(model.components)
      .filter((node) => PROTECTED_TYPES.has(node.type))
      .map((node) => node.id),
  );

  return changes.filter((change) => change.type !== "deleteNode" || !protectedIds.has(change.nodeId));
}

/** Drop manual navbar link edits — pages[] is the source of truth. */
export function filterNavbarLinkEdits(changes: Change[], model: AppModel): Change[] {
  const navbarIds = new Set(
    Object.values(model.components)
      .filter((node) => node.type === "Navbar")
      .map((node) => node.id),
  );

  return changes.filter((change) => {
    if (change.type !== "setProp" || !navbarIds.has(change.nodeId)) return true;
    return change.key !== "links" && change.key !== "linkPaths";
  });
}

function pagesChanged(changes: Change[]): boolean {
  return changes.some((change) => change.type === "addPage" || change.type === "deleteNode");
}

/** Apply deterministic fixes after LLM/deterministic edits. */
export function normalizeModel(model: AppModel, appliedChanges: Change[]): AppModel {
  let next = model;

  if (pagesChanged(appliedChanges)) {
    next = applyChanges(next, navbarSyncChanges(next));
  }

  for (const page of next.pages) {
    const root = next.components[page.rootId];
    if (root && root.children.length === 0) {
      next = applyChanges(next, bootstrapPageChanges(next, page.id));
    }
  }

  return next;
}

export function finalizeChanges(model: AppModel, changes: Change[], prompt = ""): Change[] {
  return filterNavbarLinkEdits(filterProtectedDeletes(changes, model, prompt), model);
}
