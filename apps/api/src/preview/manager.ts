import { spawn, type ChildProcess } from "node:child_process";
import type { AppModel } from "@monora/core";
import { installDeps } from "./commands.js";
import { emitProjectEvent } from "../events.js";
import {
  getActivePreviewDir,
  getStepSnapshotDir,
  snapshotExists,
  syncSnapshotToActive,
  writeStepSnapshot,
} from "./stepSnapshots.js";

const BASE_PORT = 9100;
const MAX_PORT = 9199;

type PreviewSession = {
  projectId: string;
  port: number;
  stepId: number;
  process: ChildProcess | null;
  outputDir: string;
  starting: boolean;
  ready: boolean;
  lastError: string | null;
};

const sessions = new Map<string, PreviewSession>();
const materializedSteps = new Set<string>();
const projectWriteLocks = new Map<string, Promise<void>>();
const latestPreviewStep = new Map<string, number>();
const activationLoops = new Map<string, Promise<void>>();
const pendingActivation = new Map<string, { model: AppModel; stepId: number }>();

function stepKey(projectId: string, stepId: number): string {
  return `${projectId}:${stepId}`;
}

function previewDevUrl(port: number): string {
  return `http://127.0.0.1:${port}`;
}

function isStalePreviewRequest(projectId: string, stepId: number): boolean {
  const latest = latestPreviewStep.get(projectId);
  return latest != null && latest !== stepId;
}

async function withPreviewWriteLock(projectId: string, fn: () => Promise<void>): Promise<void> {
  const prev = projectWriteLocks.get(projectId) ?? Promise.resolve();
  const work = prev.catch(() => undefined).then(fn);
  projectWriteLocks.set(projectId, work);
  await work;
}

function findFreePort(): number {
  const used = new Set([...sessions.values()].map((s) => s.port));
  for (let port = BASE_PORT; port <= MAX_PORT; port++) {
    if (!used.has(port)) return port;
  }
  throw new Error("No preview ports available");
}

function getOrCreateSession(projectId: string): PreviewSession {
  let session = sessions.get(projectId);
  if (!session) {
    session = {
      projectId,
      port: findFreePort(),
      stepId: -1,
      process: null,
      outputDir: getActivePreviewDir(projectId),
      starting: false,
      ready: false,
      lastError: null,
    };
    sessions.set(projectId, session);
  }
  return session;
}

function stopProcess(session: PreviewSession): Promise<void> {
  if (!session.process) return Promise.resolve();
  const proc = session.process;
  session.process = null;
  session.ready = false;

  return new Promise((resolve) => {
    const finish = () => {
      proc.removeAllListeners();
      resolve();
    };
    proc.once("close", finish);
    proc.kill("SIGTERM");
    setTimeout(() => {
      if (!proc.killed) proc.kill("SIGKILL");
      finish();
    }, 1500);
  });
}

function startNextDev(session: PreviewSession): Promise<void> {
  return new Promise((resolve, reject) => {
    session.starting = true;
    session.ready = false;
    session.lastError = null;

    const child = spawn(
      process.platform === "win32" ? "npx.cmd" : "npx",
      ["next", "dev", "--port", String(session.port), "--hostname", "127.0.0.1"],
      {
        cwd: session.outputDir,
        env: { ...process.env, PORT: String(session.port) },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    session.process = child;
    let settled = false;
    let logTail = "";

    const appendLog = (chunk: Buffer) => {
      logTail = (logTail + chunk.toString()).slice(-4000);
    };

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        session.starting = false;
        session.ready = true;
        console.log(`[preview] dev ready (timeout) port=${session.port}`);
        resolve();
      }
    }, 45000);

    const onReady = (data: Buffer) => {
      appendLog(data);
      const text = data.toString();
      if (text.includes("Ready") || text.includes("started server") || text.includes("Local:")) {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          session.starting = false;
          session.ready = true;
          console.log(`[preview] dev ready port=${session.port}`);
          resolve();
        }
      }
    };

    child.stdout?.on("data", onReady);
    child.stderr?.on("data", onReady);

    child.on("error", (err) => {
      session.lastError = err.message;
      session.starting = false;
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        reject(err);
      }
    });

    child.on("close", (code, signal) => {
      if (session.process === child) {
        session.process = null;
      }
      session.ready = false;
      session.starting = false;

      if (!settled && code != null && code !== 0) {
        settled = true;
        clearTimeout(timeout);
        const detail = logTail.trim().slice(-500);
        reject(
          new Error(detail || `Next.js dev server exited with code ${code}${signal ? ` (${signal})` : ""}`),
        );
      }
    });
  });
}

export type PreviewInfo = {
  url: string;
  port: number;
  ready: boolean;
  starting: boolean;
  stepId: number;
  activeStepId?: number;
  cached?: boolean;
  error?: string;
};

function buildPreviewInfo(projectId: string, requestedStepId: number): PreviewInfo {
  const session = sessions.get(projectId);
  if (!session) {
    return {
      url: "",
      port: 0,
      ready: false,
      starting: true,
      stepId: requestedStepId,
    };
  }

  const superseded = latestPreviewStep.get(projectId) !== requestedStepId;
  const activated = session.stepId === requestedStepId && session.ready && !session.starting && !superseded;

  return {
    url: previewDevUrl(session.port),
    port: session.port,
    ready: activated,
    starting: session.starting || superseded || (session.stepId !== requestedStepId && !session.ready),
    stepId: requestedStepId,
    activeStepId: session.stepId,
    cached: activated,
    error: session.lastError ?? undefined,
  };
}

/** Mark live preview session stale (per-step snapshots on disk are kept). */
export function invalidatePreviewCache(projectId: string): void {
  const session = sessions.get(projectId);
  if (session) {
    session.stepId = -1;
    session.ready = false;
    session.lastError = null;
  }
}

/** Persist Next.js sources for a timeline step (called on every commit). */
export async function materializeStepSnapshot(
  projectId: string,
  model: AppModel,
  stepId: number,
): Promise<void> {
  await withPreviewWriteLock(projectId, async () => {
    writeStepSnapshot(projectId, stepId, model);
    materializedSteps.add(stepKey(projectId, stepId));
  });
  const activeDir = getActivePreviewDir(projectId);
  void installDeps(activeDir).catch((err) => {
    console.warn(`[preview] background install failed for ${projectId}:`, err);
  });
}

export async function materializeProjectSources(
  projectId: string,
  model: AppModel,
  stepId: number,
): Promise<string> {
  await materializeStepSnapshot(projectId, model, stepId);
  return getStepSnapshotDir(projectId, stepId);
}

/** Prewarm step snapshots without starting dev (instant scrub when snapshot exists). */
export function prewarmStepSnapshots(
  projectId: string,
  models: Array<{ stepId: number; model: AppModel }>,
): void {
  for (const { stepId, model } of models) {
    void materializeStepSnapshot(projectId, model, stepId).catch((err) => {
      console.warn(`[preview] snapshot prewarm failed step=${stepId}:`, err);
    });
  }
}

async function ensurePreviewInnerUnlocked(
  projectId: string,
  model: AppModel,
  stepId: number,
): Promise<void> {
  const session = getOrCreateSession(projectId);
  const activeDir = session.outputDir;

  const devAlive =
    session.stepId === stepId &&
    session.process != null &&
    !session.process.killed &&
    session.ready &&
    !session.starting;

  if (devAlive && snapshotExists(projectId, stepId)) {
    return;
  }

  if (session.stepId === stepId && session.starting) {
    return;
  }

  if (!snapshotExists(projectId, stepId)) {
    writeStepSnapshot(projectId, stepId, model);
    materializedSteps.add(stepKey(projectId, stepId));
  }

  if (isStalePreviewRequest(projectId, stepId)) {
    console.log(`[preview] superseded before sync step=${stepId}`);
    return;
  }

  console.log(`[preview] activate project=${projectId} step=${stepId} (was ${session.stepId})`);
  emitProjectEvent(projectId, { type: "preview:status", status: "starting", stepId });
  const snapshotDir = getStepSnapshotDir(projectId, stepId);
  syncSnapshotToActive(snapshotDir, activeDir);

  if (isStalePreviewRequest(projectId, stepId)) return;

  try {
    await installDeps(activeDir);
    if (isStalePreviewRequest(projectId, stepId)) return;

    if (session.stepId !== stepId || !session.ready || !session.process) {
      await stopProcess(session);
      await startNextDev(session);
    }

    if (isStalePreviewRequest(projectId, stepId)) return;

    session.stepId = stepId;
    session.lastError = null;
    emitProjectEvent(projectId, { type: "preview:status", status: "ready", stepId });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    session.lastError = message;
    session.ready = false;
    session.starting = false;
    session.stepId = -1;
    emitProjectEvent(projectId, { type: "preview:status", status: "failed", stepId, message });
    console.error(`[preview] failed step=${stepId}:`, message);
  }
}

async function runActivationLoop(projectId: string): Promise<void> {
  try {
    while (pendingActivation.has(projectId)) {
      const next = pendingActivation.get(projectId)!;
      pendingActivation.delete(projectId);
      await withPreviewWriteLock(projectId, async () => {
        await ensurePreviewInnerUnlocked(projectId, next.model, next.stepId);
      });
    }
  } finally {
    activationLoops.delete(projectId);
  }
}

function scheduleActivation(projectId: string, model: AppModel, stepId: number): void {
  pendingActivation.set(projectId, { model, stepId });
  if (!activationLoops.has(projectId)) {
    activationLoops.set(projectId, runActivationLoop(projectId));
  }
}

export async function ensurePreview(
  projectId: string,
  model: AppModel,
  stepId: number,
): Promise<PreviewInfo> {
  latestPreviewStep.set(projectId, stepId);
  getOrCreateSession(projectId);
  scheduleActivation(projectId, model, stepId);
  return buildPreviewInfo(projectId, stepId);
}

export function stopPreview(projectId: string): void {
  const session = sessions.get(projectId);
  if (!session) return;
  void stopProcess(session);
  sessions.delete(projectId);
  activationLoops.delete(projectId);
  pendingActivation.delete(projectId);
}

export function stopAllPreviews(): void {
  for (const projectId of [...sessions.keys()]) {
    stopPreview(projectId);
  }
}

export function getPreviewInfo(projectId: string): PreviewInfo | null {
  const session = sessions.get(projectId);
  if (!session) return null;
  return {
    url: previewDevUrl(session.port),
    port: session.port,
    ready: session.ready,
    starting: session.starting,
    stepId: session.stepId,
    error: session.lastError ?? undefined,
  };
}

export async function prewarmPreview(projectId: string, model: AppModel, stepId: number): Promise<void> {
  await materializeStepSnapshot(projectId, model, stepId);
  scheduleActivation(projectId, model, stepId);
}

/** @deprecated Use materializeStepSnapshot */
export async function syncPreviewFiles(projectId: string, model: AppModel, stepId: number): Promise<void> {
  await prewarmPreview(projectId, model, stepId);
}
