import type { AppModel, ComponentNode } from "@monora/core";

export type ComponentRenderer = (
  model: AppModel, 
  node: ComponentNode, 
  props: any, 
  children: string, 
  context: {
    esc: (v: unknown) => string;
    nodeAttrs: (n: ComponentNode, extra?: string) => string;
    pageLink: (path: string, label: string) => string;
    pad: string;
  }
) => string;

export interface ComponentDefinition {
  type: string;
  render: ComponentRenderer;
}

const Registry: Map<string, ComponentDefinition> = new Map();

export function registerComponent(def: ComponentDefinition) {
  Registry.set(def.type, def);
}

export function getRenderer(type: string): ComponentRenderer | undefined {
  return Registry.get(type)?.render;
}
