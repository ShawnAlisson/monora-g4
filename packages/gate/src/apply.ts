import type { AppModel, Change, ComponentNode } from "@monora/core";

function slugId(prefix: string, value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
  return `${prefix}-${slug || "item"}`;
}

export function applyChanges(model: AppModel, changes: Change[]): AppModel {
  let next: AppModel = structuredClone(model);

  for (const change of changes) {
    switch (change.type) {
      case "setName":
        next = { ...next, name: change.name };
        break;

      case "setTheme":
        next = { ...next, theme: { ...next.theme, ...change.theme } };
        break;

      case "addPage": {
        const pageId = change.pageId ?? slugId("page", change.path);
        const rootId = change.rootId ?? slugId("root", change.title);
        const root: ComponentNode = {
          id: rootId,
          type: "Section",
          props: { title: change.title },
          layout: { x: 0, y: 0, w: 12, h: 1 },
          children: [],
        };
        next = {
          ...next,
          pages: [...next.pages, { id: pageId, path: change.path, title: change.title, rootId }],
          components: { ...next.components, [rootId]: root },
        };
        break;
      }

      case "addComponent": {
        const components = { ...next.components, [change.component.id]: change.component };
        if (change.parentId && components[change.parentId]) {
          const parent = { ...components[change.parentId] };
          parent.children = [...parent.children, change.component.id];
          components[change.parentId] = parent;
        } else {
          const page = next.pages.find((p) => p.id === change.pageId);
          if (page && components[page.rootId]) {
            const root = { ...components[page.rootId] };
            root.children = [...root.children, change.component.id];
            components[page.rootId] = root;
          }
        }
        next = { ...next, components };
        break;
      }

      case "moveNode": {
        const node = next.components[change.nodeId];
        if (!node) break;
        next = {
          ...next,
          components: {
            ...next.components,
            [change.nodeId]: { ...node, layout: change.layout },
          },
        };
        break;
      }

      case "reorderNode": {
        const parent = next.components[change.parentId];
        if (!parent || !parent.children.includes(change.nodeId)) break;
        const children = parent.children.filter((c) => c !== change.nodeId);
        const index = Math.min(change.index, children.length);
        children.splice(index, 0, change.nodeId);
        next = {
          ...next,
          components: {
            ...next.components,
            [change.parentId]: { ...parent, children },
          },
        };
        break;
      }

      case "setProp": {
        const node = next.components[change.nodeId];
        if (!node) break;
        next = {
          ...next,
          components: {
            ...next.components,
            [change.nodeId]: {
              ...node,
              props: { ...node.props, [change.key]: change.value },
            },
          },
        };
        break;
      }

      case "addDataModel":
        next = { ...next, data: [...next.data, change.model] };
        break;

      case "addApiRoute":
        next = { ...next, api: [...next.api, change.route] };
        break;

      case "deleteNode": {
        const components = { ...next.components };
        const deletedNode = components[change.nodeId];
        delete components[change.nodeId];
        for (const [id, node] of Object.entries(components)) {
          if (node.children.includes(change.nodeId)) {
            components[id] = {
              ...node,
              children: node.children.filter((c) => c !== change.nodeId),
            };
          }
        }
        next = {
          ...next,
          components,
          pages: next.pages.map((p) => {
            if (p.rootId !== change.nodeId) return p;
            const newRoot = deletedNode?.children.find((id) => components[id]);
            return newRoot ? { ...p, rootId: newRoot } : p;
          }),
        };
        break;
      }
    }
  }

  return next;
}
