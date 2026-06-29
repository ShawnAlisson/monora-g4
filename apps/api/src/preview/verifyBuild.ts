import type { AppModel, PipelineEvent } from "@monora/core";
import { gateApply } from "@monora/gate";
import { generateNextApp, getGeneratedDir } from "@monora/codegen";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runBuildFixAgent } from "../agents/buildFixAgent.js";
import {
  applyFilePatches,
  applyKnownBuildFixes,
  runBuildFixCodegenAgent,
} from "../agents/buildFixCodegen.js";
import { installDeps, runNextBuild } from "./commands.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, "../../../..");
const MAX_ATTEMPTS = 8;

export type VerifyBuildOptions = {
  projectId: string;
  model: AppModel;
  apiKey: string;
  onEvent?: (event: PipelineEvent) => void;
};

async function tryFixBuildFailure(
  opts: VerifyBuildOptions,
  current: AppModel,
  outputDir: string,
  buildLog: string,
  attempt: number,
): Promise<{ model: AppModel; skipRegenerate: boolean } | null> {
  const { apiKey, onEvent } = opts;

  onEvent?.({ type: "build:verify", status: "fixing", attempt });

  // 1. Known rule-based fixes (instant, no tokens)
  if (applyKnownBuildFixes(outputDir, buildLog)) {
    console.log("[build-verify] applied known build fix");
    return { model: current, skipRegenerate: true };
  }

  // 2. LLM AppModel fixes
  const modelFix = await runBuildFixAgent(apiKey, current, buildLog, attempt);
  if (modelFix && modelFix.changes.length > 0) {
    const gated = gateApply(current, modelFix.changes);
    if (gated.ok) {
      console.log(
        `[build-verify] model fix: ${modelFix.changes.map((c) => c.type).join(", ")}`,
      );
      return { model: gated.model, skipRegenerate: false };
    }
    console.warn("[build-verify] model fix rejected:", gated.errors.join("; "));
  }

  // 3. LLM source file patches (for template/TSX errors AppModel can't fix)
  const codegenFix = await runBuildFixCodegenAgent(apiKey, outputDir, buildLog, attempt);
  if (codegenFix && codegenFix.patches.length > 0) {
    applyFilePatches(outputDir, codegenFix.patches);
    console.log(`[build-verify] codegen fix: ${codegenFix.patches.length} file(s)`);
    return { model: current, skipRegenerate: true };
  }

  console.warn(`[build-verify] no fix produced on attempt ${attempt}`);
  return null;
}

/**
 * Generate the Next.js app, run `next build`, and auto-fix until it passes.
 * Tries: known fixes → AppModel agent → source patch agent → retry.
 */
export async function verifyAndFixModelBuild(opts: VerifyBuildOptions): Promise<AppModel> {
  const { projectId, onEvent } = opts;
  let current = opts.model;
  const outputDir = getGeneratedDir(ROOT_DIR, projectId);
  let skipRegenerate = false;
  let lastLog = "";

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    onEvent?.({ type: "build:verify", status: "building", attempt });
    console.log(`[build-verify] attempt ${attempt}/${MAX_ATTEMPTS} project=${projectId}`);

    if (!skipRegenerate) {
      generateNextApp(current, { outputDir, projectId });
    }
    skipRegenerate = false;

    await installDeps(outputDir);

    const build = await runNextBuild(outputDir);
    if (build.ok) {
      onEvent?.({ type: "build:verify", status: "passed", attempt });
      console.log(`[build-verify] passed on attempt ${attempt}`);
      return current;
    }

    lastLog = build.log;
    onEvent?.({
      type: "build:verify",
      status: "failed",
      attempt,
      message: build.log.slice(-300),
    });
    console.warn(`[build-verify] build failed attempt ${attempt}`);

    if (attempt >= MAX_ATTEMPTS) break;

    const fixResult = await tryFixBuildFailure(opts, current, outputDir, build.log, attempt);
    if (fixResult) {
      current = fixResult.model;
      skipRegenerate = fixResult.skipRegenerate;
      continue;
    }

    // No fix yet — regenerate on next attempt may sync updated template
    skipRegenerate = false;
  }

  throw new Error(
    `Generated site failed to build after ${MAX_ATTEMPTS} fix attempts. ${lastLog.slice(-600)}`,
  );
}
