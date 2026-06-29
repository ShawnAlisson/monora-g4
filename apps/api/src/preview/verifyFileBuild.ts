import type { PipelineEvent } from "@monora/core";
import {
  applyFilePatches,
  applyKnownBuildFixes,
  runBuildFixCodegenAgent,
} from "../agents/buildFixCodegen.js";
import { applyKnownSourceFixes, sanitizeAppSources } from "../agents/codeSanitize.js";
import { installDeps, runNextBuild } from "./commands.js";

const MAX_ATTEMPTS = 6;

export type VerifyFileBuildOptions = {
  outputDir: string;
  apiKey: string;
  onEvent?: (event: PipelineEvent) => void;
};

/**
 * Run next build on an on-disk Next.js app and auto-fix TSX errors via file patches.
 * No AppModel regeneration — source files are the source of truth.
 */
export async function verifyAndFixFileBuild(opts: VerifyFileBuildOptions): Promise<void> {
  const { outputDir, apiKey, onEvent } = opts;
  let lastLog = "";

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    onEvent?.({ type: "build:verify", status: "building", attempt });
    console.log(`[file-build-verify] attempt ${attempt}/${MAX_ATTEMPTS}`);

    await installDeps(outputDir);

    const build = await runNextBuild(outputDir);
    if (build.ok) {
      onEvent?.({ type: "build:verify", status: "passed", attempt });
      console.log(`[file-build-verify] passed on attempt ${attempt}`);
      return;
    }

    lastLog = build.log;
    onEvent?.({
      type: "build:verify",
      status: "failed",
      attempt,
      message: build.log.slice(-300),
    });
    console.warn(`[file-build-verify] build failed attempt ${attempt}`);

    if (attempt >= MAX_ATTEMPTS) break;

    onEvent?.({ type: "build:verify", status: "fixing", attempt });

    if (applyKnownBuildFixes(outputDir, build.log)) {
      console.log("[file-build-verify] applied known fix");
      continue;
    }

    if (applyKnownSourceFixes(outputDir, build.log)) {
      console.log("[file-build-verify] applied source sanitize fix");
      continue;
    }

    const codegenFix = await runBuildFixCodegenAgent(apiKey, outputDir, build.log, attempt);
    if (codegenFix?.patches.length) {
      applyFilePatches(outputDir, codegenFix.patches);
      sanitizeAppSources(outputDir);
      const { ensureLinkedPages } = await import("./fileOps.js");
      ensureLinkedPages(outputDir);
      console.log(`[file-build-verify] codegen fix: ${codegenFix.patches.length} file(s)`);
      continue;
    }

    console.warn(`[file-build-verify] no fix on attempt ${attempt}`);
  }

  throw new Error(
    `Site failed to build after ${MAX_ATTEMPTS} attempts. ${lastLog.slice(-600)}`,
  );
}
