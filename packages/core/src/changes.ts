import { z } from "zod";
import { ApiRouteSchema, ComponentNodeSchema, DataModelSchema, ThemeSchema } from "./model.js";

export const ChangeSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("addPage"),
    path: z.string(),
    title: z.string(),
    pageId: z.string().optional(),
    rootId: z.string().optional(),
  }),
  z.object({
    type: z.literal("addComponent"),
    pageId: z.string(),
    component: ComponentNodeSchema,
    parentId: z.string().optional(),
  }),
  z.object({
    type: z.literal("moveNode"),
    nodeId: z.string(),
    layout: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
  }),
  z.object({
    type: z.literal("reorderNode"),
    nodeId: z.string(),
    parentId: z.string(),
    index: z.number().int().min(0),
  }),
  z.object({
    type: z.literal("setProp"),
    nodeId: z.string(),
    key: z.string(),
    value: z.unknown(),
  }),
  z.object({
    type: z.literal("addDataModel"),
    model: DataModelSchema,
  }),
  z.object({
    type: z.literal("addApiRoute"),
    route: ApiRouteSchema,
  }),
  z.object({
    type: z.literal("setTheme"),
    theme: ThemeSchema.partial(),
  }),
  z.object({
    type: z.literal("deleteNode"),
    nodeId: z.string(),
  }),
  z.object({
    type: z.literal("setName"),
    name: z.string(),
  }),
]);

export type Change = z.infer<typeof ChangeSchema>;

export const BuilderOutputSchema = z.object({
  label: z.string(),
  changes: z.array(ChangeSchema),
});
export type BuilderOutput = z.infer<typeof BuilderOutputSchema>;
