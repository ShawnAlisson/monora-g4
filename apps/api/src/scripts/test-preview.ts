import { createEmptyAppModel } from "@monora/core";
import { gateApply } from "@monora/gate";
import { blueprintToChanges } from "../agents/blueprintToChanges.js";
import { analyzePrompt, analyzedToBlueprint, analyzedToLayoutIntent } from "../agents/promptAnalyzer.js";
import { ensurePreview } from "../preview/manager.js";

async function main() {
  const prompt = "Build a modern SaaS landing page for a project management tool";
  const analyzed = analyzePrompt(prompt);
  const blueprint = analyzedToBlueprint(analyzed);
  const layoutIntent = analyzedToLayoutIntent(analyzed);
  const base = createEmptyAppModel("test-api", "TaskFlow");
  const changes = blueprintToChanges(blueprint, base, layoutIntent, prompt, analyzed);
  const gated = gateApply(base, changes);
  if (!gated.ok) throw new Error("gate failed");

  console.log("Starting preview...");
  const info = await ensurePreview("test-api", gated.model, 1);
  console.log(JSON.stringify(info, null, 2));

  if (info.ready) {
    const res = await fetch(info.url);
    console.log("Preview HTTP status:", res.status);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
