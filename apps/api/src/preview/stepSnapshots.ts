import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AppModel } from "@monora/core";
import { generateNextApp, getGeneratedDir } from "@monora/codegen";

import { copySnapshotDir, siteFilesExist } from "./fileOps.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, "../../../..");

const SKIP_COPY = new Set(["node_modules", ".next", "steps", ".git"]);

export function getActivePreviewDir(projectId: string): string {
  return getGeneratedDir(ROOT_DIR, projectId);
}

export function getStepSnapshotDir(projectId: string, stepId: number): string {
  return join(getActivePreviewDir(projectId), "steps", String(stepId));
}

export function snapshotExists(projectId: string, stepId: number): boolean {
  const dir = getStepSnapshotDir(projectId, stepId);
  return existsSync(join(dir, "package.json")) && existsSync(join(dir, "app"));
}

/** Copy generated sources from a step snapshot into the active Next.js app dir (keeps node_modules). */
export function syncSnapshotToActive(snapshotDir: string, activeDir: string): void {
  mkdirSync(activeDir, { recursive: true });

  for (const entry of readdirSync(snapshotDir, { withFileTypes: true })) {
    if (SKIP_COPY.has(entry.name)) continue;
    const src = join(snapshotDir, entry.name);
    const dest = join(activeDir, entry.name);
    if (entry.isDirectory()) {
      rmSync(dest, { recursive: true, force: true });
      cpSync(src, dest, { recursive: true });
    } else {
      cpSync(src, dest);
    }
  }
}

/** Copy one step snapshot to another (sources only, no node_modules). */
export function copyStepSnapshot(projectId: string, fromStepId: number, toStepId: number): void {
  const fromDir = getStepSnapshotDir(projectId, fromStepId);
  const toDir = getStepSnapshotDir(projectId, toStepId);
  if (!snapshotExists(projectId, fromStepId)) return;
  mkdirSync(dirname(toDir), { recursive: true });
  copySnapshotDir(fromDir, toDir);
}

/** Write immutable Next.js sources for a timeline step (no node_modules). */
export function writeStepSnapshot(projectId: string, stepId: number, model: AppModel): string {
  const snapDir = getStepSnapshotDir(projectId, stepId);
  mkdirSync(dirname(snapDir), { recursive: true });
  if (siteFilesExist(snapDir)) {
    return snapDir;
  }
  generateNextApp(model, { outputDir: snapDir, projectId, stepId });
  return snapDir;
}
