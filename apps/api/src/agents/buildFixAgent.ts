import {
  EDITOR_OUTPUT_JSON_SCHEMA,
  type AppModel,
  type Change,
} from "@monora/core";
import { cerebrasChat, type ChatMessage } from "../llm/cerebras.js";
import { parseEditorOutput, summarizeModelForEditor } from "./modelEditor.js";

const BUILD_FIX_SYSTEM = `You are Monora Build Fix Agent. A Next.js site is generated from an AppModel JSON tree.
The production build (next build) FAILED. Your job: output minimal AppModel changes[] that will fix the build.

The codegen renders components to React/TSX. Build errors usually come from:
- Invalid or unescaped characters in component props (quotes, newlines, JSX-breaking text) → setProp with sanitized plain text
- Empty or malformed component data → setProp with safe defaults or deleteNode to remove broken component
- Theme/CSS issues → setTheme adjustments

Available change types:
- setTheme: { theme: { primary?, background?, text?, font?, radius?, darkMode? } }
- setName: { name: string }
- setProp: { nodeId, key, value } — value must be a plain string safe for JSX text content
- deleteNode: { nodeId } — remove a broken component entirely

Rules:
1. Use ONLY nodeIds from the provided model.components
2. Prefer setProp to sanitize/fix text over deleteNode
3. Strip or replace characters that break JSX: unescaped quotes, backticks, raw HTML, newlines in single-line props
4. Do NOT rebuild the whole site — minimal surgical fixes only
5. label: short description like "Fixed hero text encoding"

Output JSON with label and changes[].`;

export type BuildFixResult = {
  label: string;
  changes: Change[];
  latencyMs: number;
};

export async function runBuildFixAgent(
  apiKey: string,
  model: AppModel,
  buildLog: string,
  attempt: number,
): Promise<BuildFixResult | null> {
  const summary = summarizeModelForEditor(model);

  const messages: ChatMessage[] = [
    { role: "system", content: BUILD_FIX_SYSTEM },
    {
      role: "user",
      content: `Build attempt ${attempt} failed.

Build error log (last lines):
${buildLog.slice(-6000)}

Current AppModel:
${JSON.stringify(summary, null, 2)}

Output fix JSON with label and changes[].`,
    },
  ];

  try {
    const result = await cerebrasChat<{ label: string; changes: unknown[] }>({
      apiKey,
      messages,
      label: "build-fix",
      schema: { name: "BuildFixOutput", schema: EDITOR_OUTPUT_JSON_SCHEMA as Record<string, unknown> },
    });

    const changes = parseEditorOutput(result.data);
    if (changes.length === 0) return null;

    return {
      label: typeof result.data.label === "string" ? result.data.label : "Build fix",
      changes,
      latencyMs: result.latencyMs,
    };
  } catch (err) {
    console.warn("[buildFixAgent] failed:", err);
    return null;
  }
}
