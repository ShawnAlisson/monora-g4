import { z } from "zod";

export const ComponentTypes = [
  "Section",
  "Hero",
  "Text",
  "Button",
  "Grid",
  "Form",
  "Table",
  "Navbar",
  "Footer",
  "FeatureCard",
  "ProductCard",
] as const;

export const ComponentTypeSchema = z.enum(ComponentTypes);
export type ComponentType = z.infer<typeof ComponentTypeSchema>;

export const LayoutSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
});
export type Layout = z.infer<typeof LayoutSchema>;

export const ThemeSchema = z.object({
  primary: z.string(),
  font: z.string(),
  radius: z.string(),
  background: z.string().optional(),
  text: z.string().optional(),
  darkMode: z.boolean().optional(),
});
export type Theme = z.infer<typeof ThemeSchema>;

export const ComponentNodeSchema = z.object({
  id: z.string(),
  type: ComponentTypeSchema,
  props: z.record(z.unknown()),
  layout: LayoutSchema,
  children: z.array(z.string()),
});
export type ComponentNode = z.infer<typeof ComponentNodeSchema>;

export const PageSchema = z.object({
  id: z.string(),
  path: z.string(),
  title: z.string(),
  rootId: z.string(),
});
export type Page = z.infer<typeof PageSchema>;

export const DataFieldSchema = z.object({
  name: z.string(),
  type: z.enum(["string", "number", "boolean", "date"]),
});
export type DataField = z.infer<typeof DataFieldSchema>;

export const DataModelSchema = z.object({
  id: z.string(),
  name: z.string(),
  fields: z.array(DataFieldSchema),
});
export type DataModel = z.infer<typeof DataModelSchema>;

export const ApiRouteSchema = z.object({
  id: z.string(),
  method: z.string(),
  path: z.string(),
  handler: z.string(),
});
export type ApiRoute = z.infer<typeof ApiRouteSchema>;

export const AppModelSchema = z.object({
  id: z.string(),
  name: z.string(),
  theme: ThemeSchema,
  pages: z.array(PageSchema),
  components: z.record(ComponentNodeSchema),
  data: z.array(DataModelSchema),
  api: z.array(ApiRouteSchema),
  assets: z.record(
    z.object({
      url: z.string(),
      type: z.enum(["image", "file"]),
    }),
  ),
});
export type AppModel = z.infer<typeof AppModelSchema>;

export function createEmptyAppModel(id: string, name = "Untitled App"): AppModel {
  return {
    id,
    name,
    theme: { primary: "#3d6fd4", font: "system-ui, sans-serif", radius: "8px" },
    pages: [],
    components: {},
    data: [],
    api: [],
    assets: {},
  };
}
