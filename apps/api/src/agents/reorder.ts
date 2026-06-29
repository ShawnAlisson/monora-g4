import type { AppModel, Change } from "@monora/core";

function findParentId(model: AppModel, nodeId: string): string | null {
  for (const [id, node] of Object.entries(model.components)) {
    if (node.children.includes(nodeId)) return id;
  }
  return null;
}

export function buildReorderChange(
  model: AppModel,
  nodeId: string,
  targetNodeId: string,
): Change | null {
  const parentId = findParentId(model, nodeId);
  const targetParentId = findParentId(model, targetNodeId);
  if (!parentId || parentId !== targetParentId) return null;

  const parent = model.components[parentId];
  if (!parent) return null;

  const children = [...parent.children];
  const fromIdx = children.indexOf(nodeId);
  const toIdx = children.indexOf(targetNodeId);
  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return null;

  children.splice(fromIdx, 1);
  children.splice(toIdx, 0, nodeId);

  return { type: "reorderNode", nodeId, parentId, index: children.indexOf(nodeId) };
}

export function buildMoveChange(
  model: AppModel,
  nodeId: string,
  direction: "up" | "down",
): Change | null {
  const parentId = findParentId(model, nodeId);
  if (!parentId) return null;

  const parent = model.components[parentId];
  const index = parent.children.indexOf(nodeId);
  if (index < 0) return null;

  const nextIndex = direction === "up" ? index - 1 : index + 1;
  if (nextIndex < 0 || nextIndex >= parent.children.length) return null;

  return { type: "reorderNode", nodeId, parentId, index: nextIndex };
}
