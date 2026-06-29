import { z } from "zod";
import { ThemeSchema } from "./model.js";

export const AgentRoleSchema = z.enum(["vision", "architect", "builder"]);
export type AgentRole = z.infer<typeof AgentRoleSchema>;

export const LayoutIntentSchema = z.object({
  appName: z.string(),
  sections: z.array(
    z.object({
      name: z.string(),
      purpose: z.string(),
      layout: z.string(),
    }),
  ),
  colors: z.object({
    primary: z.string(),
    background: z.string(),
    text: z.string(),
  }),
  hierarchy: z.array(z.string()),
});
export type LayoutIntent = z.infer<typeof LayoutIntentSchema>;

export const BlueprintPageSchema = z.object({
  path: z.string(),
  title: z.string(),
  sections: z.array(z.string()),
});
export type BlueprintPage = z.infer<typeof BlueprintPageSchema>;

export const AppBlueprintSchema = z.object({
  pages: z.array(BlueprintPageSchema),
  data: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      fields: z.array(
        z.object({
          name: z.string(),
          type: z.enum(["string", "number", "boolean", "date"]),
        }),
      ),
    }),
  ),
  routes: z.array(
    z.object({
      id: z.string(),
      method: z.string(),
      path: z.string(),
      handler: z.string(),
    }),
  ),
  theme: ThemeSchema,
});
export type AppBlueprint = z.infer<typeof AppBlueprintSchema>;

export const LAYOUT_INTENT_JSON_SCHEMA = {
  type: "object",
  properties: {
    appName: { type: "string" },
    sections: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          purpose: { type: "string" },
          layout: { type: "string" },
        },
        required: ["name", "purpose", "layout"],
        additionalProperties: false,
      },
    },
    colors: {
      type: "object",
      properties: {
        primary: { type: "string" },
        background: { type: "string" },
        text: { type: "string" },
      },
      required: ["primary", "background", "text"],
      additionalProperties: false,
    },
    hierarchy: {
      type: "array",
      items: { type: "string" },
    },
  },
  required: ["appName", "sections", "colors", "hierarchy"],
  additionalProperties: false,
} as const;

export const APP_BLUEPRINT_JSON_SCHEMA = {
  type: "object",
  properties: {
    pages: {
      type: "array",
      items: {
        type: "object",
        properties: {
          path: { type: "string" },
          title: { type: "string" },
          sections: { type: "array", items: { type: "string" } },
        },
        required: ["path", "title", "sections"],
        additionalProperties: false,
      },
    },
    data: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          fields: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                type: { type: "string", enum: ["string", "number", "boolean", "date"] },
              },
              required: ["name", "type"],
              additionalProperties: false,
            },
          },
        },
        required: ["id", "name", "fields"],
        additionalProperties: false,
      },
    },
    routes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          method: { type: "string" },
          path: { type: "string" },
          handler: { type: "string" },
        },
        required: ["id", "method", "path", "handler"],
        additionalProperties: false,
      },
    },
    theme: {
      type: "object",
      properties: {
        primary: { type: "string" },
        font: { type: "string" },
        radius: { type: "string" },
      },
      required: ["primary", "font", "radius"],
      additionalProperties: false,
    },
  },
  required: ["pages", "data", "routes", "theme"],
  additionalProperties: false,
} as const;

/** Structured output for the Model Editor agent (follow-up prompts on existing apps). */
export const EDITOR_OUTPUT_JSON_SCHEMA = {
  type: "object",
  properties: {
    label: { type: "string", description: "Short step label, e.g. 'Added dark mode toggle'" },
    changes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: ["setTheme", "setName", "setProp", "deleteNode", "addPage", "addComponent"],
          },
          theme: {
            type: "object",
            properties: {
              primary: { type: "string" },
              font: { type: "string" },
              radius: { type: "string" },
              background: { type: "string" },
              text: { type: "string" },
              darkMode: { type: "boolean" },
            },
            additionalProperties: false,
          },
          name: { type: "string" },
          nodeId: { type: "string" },
          key: { type: "string" },
          value: { type: "string" },
          path: { type: "string", description: "Page path for addPage, e.g. /about" },
          title: { type: "string", description: "Page title for addPage" },
          pageId: { type: "string", description: "Target page id for addComponent" },
          parentId: { type: "string", description: "Parent node id for addComponent" },
          componentType: {
            type: "string",
            enum: [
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
            ],
          },
          componentId: { type: "string" },
          propsJson: { type: "string", description: "JSON string of component props for addComponent" },
        },
        required: ["type"],
        additionalProperties: false,
      },
    },
  },
  required: ["label", "changes"],
  additionalProperties: false,
} as const;
