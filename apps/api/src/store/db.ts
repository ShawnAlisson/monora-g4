import { mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import {
  createEmptyAppModel,
  type AgentRole,
  type AppModel,
  type Project,
  type Receipt,
  type TimelineStep,
} from "@monora/core";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, "../../..");
const dataDir = join(rootDir, "data");
mkdirSync(dataDir, { recursive: true });

export const db = new DatabaseSync(join(dataDir, "monora.sqlite"));

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    head_step_id INTEGER
  );
  CREATE TABLE IF NOT EXISTS steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL,
    label TEXT NOT NULL,
    model_json TEXT NOT NULL,
    prompt TEXT,
    parent_step_id INTEGER,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id)
  );
  CREATE TABLE IF NOT EXISTS receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    step_id INTEGER NOT NULL,
    project_id TEXT NOT NULL,
    role TEXT NOT NULL,
    accepted INTEGER NOT NULL,
    code TEXT NOT NULL,
    message TEXT NOT NULL,
    latency_ms INTEGER,
    usage_json TEXT,
    time_info_json TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (step_id) REFERENCES steps(id)
  );
  CREATE TABLE IF NOT EXISTS effects (
    key TEXT PRIMARY KEY,
    project_id TEXT,
    step_id INTEGER,
    kind TEXT NOT NULL,
    input TEXT NOT NULL,
    output TEXT NOT NULL,
    reused INTEGER NOT NULL DEFAULT 0,
    role TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS steps_project_id ON steps(project_id, id);
  CREATE INDEX IF NOT EXISTS receipts_step_id ON receipts(step_id);
  CREATE INDEX IF NOT EXISTS effects_project_id ON effects(project_id);
`);

function migrateSchema(): void {
  const stepCols = db.prepare("PRAGMA table_info(steps)").all() as Array<{ name: string }>;
  if (!stepCols.some((c) => c.name === "parent_step_id")) {
    db.exec("ALTER TABLE steps ADD COLUMN parent_step_id INTEGER");
  }

  const projectCols = db.prepare("PRAGMA table_info(projects)").all() as Array<{ name: string }>;
  if (!projectCols.some((c) => c.name === "head_step_id")) {
    db.exec("ALTER TABLE projects ADD COLUMN head_step_id INTEGER");
  }

  const projects = db.prepare("SELECT id FROM projects").all() as Array<{ id: string }>;
  for (const { id } of projects) {
    const head = db
      .prepare("SELECT head_step_id FROM projects WHERE id = ?")
      .get(id) as { head_step_id: number | null } | undefined;
    if (head?.head_step_id != null) continue;

    const steps = db
      .prepare("SELECT id FROM steps WHERE project_id = ? ORDER BY id ASC")
      .all(id) as Array<{ id: number }>;

    if (steps.length === 0) continue;

    for (let i = 1; i < steps.length; i++) {
      db.prepare(
        "UPDATE steps SET parent_step_id = ? WHERE id = ? AND project_id = ? AND parent_step_id IS NULL",
      ).run(steps[i - 1]!.id, steps[i]!.id, id);
    }

    const lastId = steps[steps.length - 1]!.id;
    db.prepare("UPDATE projects SET head_step_id = ? WHERE id = ?").run(lastId, id);
  }
}

migrateSchema();

export function effectKey(kind: string, input: unknown): string {
  return createHash("sha256").update(`${kind}:${JSON.stringify(input)}`).digest("hex");
}

export function getHeadStep(projectId: string): number {
  const row = db
    .prepare("SELECT head_step_id FROM projects WHERE id = ?")
    .get(projectId) as { head_step_id: number | null } | undefined;
  if (row?.head_step_id) return row.head_step_id;

  const fallback = db
    .prepare("SELECT COALESCE(MAX(id), 0) AS step FROM steps WHERE project_id = ?")
    .get(projectId) as { step: number };
  return fallback.step;
}

function setHeadStep(projectId: string, stepId: number): void {
  db.prepare("UPDATE projects SET head_step_id = ?, updated_at = ? WHERE id = ?").run(
    stepId,
    new Date().toISOString(),
    projectId,
  );
}

/** Walk from head to root; returns step ids oldest → newest on active branch. */
export function getActiveBranchIds(projectId: string): number[] {
  const head = getHeadStep(projectId);
  if (head === 0) return [];

  const chain: number[] = [];
  let current: number | null = head;
  const seen = new Set<number>();

  while (current != null && !seen.has(current)) {
    seen.add(current);
    chain.push(current);
    const row = db
      .prepare("SELECT parent_step_id FROM steps WHERE id = ? AND project_id = ?")
      .get(current, projectId) as { parent_step_id: number | null } | undefined;
    current = row?.parent_step_id ?? null;
  }

  return chain.reverse();
}

export function createProject(name: string): Project {
  const id = `proj-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    "INSERT INTO projects (id, name, created_at, updated_at, head_step_id) VALUES (?, ?, ?, ?, NULL)",
  ).run(id, name, now, now);
  const model = createEmptyAppModel(id, name);
  const stepId = insertStep(id, "Initial state", model, null, null);
  return { id, name, createdAt: now, updatedAt: now, headStep: stepId };
}

export function listProjects(): Project[] {
  const rows = db
    .prepare("SELECT id, name, created_at, updated_at FROM projects ORDER BY updated_at DESC")
    .all() as Array<{ id: string; name: string; created_at: string; updated_at: string }>;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    headStep: getHeadStep(row.id),
  }));
}

export function getProject(id: string): Project | null {
  const row = db
    .prepare("SELECT id, name, created_at, updated_at FROM projects WHERE id = ?")
    .get(id) as { id: string; name: string; created_at: string; updated_at: string } | undefined;
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    headStep: getHeadStep(id),
  };
}

export function touchProject(id: string): void {
  db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    id,
  );
}

export function renameProject(id: string, name: string): Project | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const existing = getProject(id);
  if (!existing) return null;
  const now = new Date().toISOString();
  db.prepare("UPDATE projects SET name = ?, updated_at = ? WHERE id = ?").run(trimmed, now, id);
  return { ...existing, name: trimmed, updatedAt: now };
}

export function deleteProject(id: string): boolean {
  const existing = getProject(id);
  if (!existing) return false;
  db.prepare("DELETE FROM receipts WHERE project_id = ?").run(id);
  db.prepare("DELETE FROM effects WHERE project_id = ?").run(id);
  db.prepare("DELETE FROM steps WHERE project_id = ?").run(id);
  db.prepare("DELETE FROM projects WHERE id = ?").run(id);
  return true;
}

export function updateStepModel(stepId: number, model: AppModel): void {
  db.prepare("UPDATE steps SET model_json = ? WHERE id = ?").run(JSON.stringify(model), stepId);
}

export function insertStep(
  projectId: string,
  label: string,
  model: AppModel,
  prompt: string | null,
  parentStepId: number | null = null,
): number {
  const now = new Date().toISOString();
  const result = db
    .prepare(
      "INSERT INTO steps (project_id, label, model_json, prompt, parent_step_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(projectId, label, JSON.stringify(model), prompt, parentStepId, now);
  const stepId = Number(result.lastInsertRowid);
  setHeadStep(projectId, stepId);
  return stepId;
}

export function getModelAtStep(projectId: string, step?: number): AppModel | null {
  const head = getHeadStep(projectId);
  if (head === 0) return null;
  const target = step ?? head;
  const row = db
    .prepare("SELECT model_json FROM steps WHERE project_id = ? AND id = ?")
    .get(projectId, target) as { model_json: string } | undefined;
  if (!row) return null;
  return JSON.parse(row.model_json) as AppModel;
}

export type BranchSummary = {
  headStepId: number;
  label: string;
  stepCount: number;
  forkAtStepId: number | null;
  isActive: boolean;
};

export function listBranches(projectId: string): BranchSummary[] {
  const steps = db
    .prepare(
      "SELECT id, label, prompt, parent_step_id, created_at FROM steps WHERE project_id = ? ORDER BY id ASC",
    )
    .all(projectId) as Array<{
    id: number;
    label: string;
    prompt: string | null;
    parent_step_id: number | null;
    created_at: string;
  }>;

  if (steps.length === 0) return [];

  const childCount = new Map<number, number>();
  const hasChild = new Set<number>();
  for (const step of steps) {
    if (step.parent_step_id != null) {
      childCount.set(step.parent_step_id, (childCount.get(step.parent_step_id) ?? 0) + 1);
      hasChild.add(step.parent_step_id);
    }
  }

  const leaves = steps.filter((s) => !hasChild.has(s.id));
  const activeHead = getHeadStep(projectId);
  const byId = new Map(steps.map((s) => [s.id, s]));

  function walkChain(headId: number): number[] {
    const chain: number[] = [];
    let current: number | null = headId;
    const seen = new Set<number>();
    while (current != null && !seen.has(current)) {
      seen.add(current);
      chain.push(current);
      current = byId.get(current)?.parent_step_id ?? null;
    }
    return chain.reverse();
  }

  function forkPoint(chain: number[]): number | null {
    for (let i = 1; i < chain.length; i++) {
      const parent = chain[i - 1]!;
      if ((childCount.get(parent) ?? 0) > 1) return parent;
    }
    return null;
  }

  return leaves
    .map((leaf) => {
      const chain = walkChain(leaf.id);
      const tip = byId.get(leaf.id)!;
      const label =
        tip.prompt?.trim().slice(0, 56) ||
        (tip.label !== "Initial state" && tip.label !== "Manual edit" ? tip.label : null) ||
        `Branch ending at step ${leaf.id}`;
      return {
        headStepId: leaf.id,
        label,
        stepCount: chain.length,
        forkAtStepId: forkPoint(chain),
        isActive: leaf.id === activeHead,
      };
    })
    .sort((a, b) => {
      const aLatest = byId.get(a.headStepId)?.created_at ?? "";
      const bLatest = byId.get(b.headStepId)?.created_at ?? "";
      return new Date(bLatest).getTime() - new Date(aLatest).getTime();
    });
}

export function switchBranch(projectId: string, headStepId: number): boolean {
  const row = db
    .prepare("SELECT id FROM steps WHERE project_id = ? AND id = ?")
    .get(projectId, headStepId) as { id: number } | undefined;
  if (!row) return false;
  setHeadStep(projectId, headStepId);
  return true;
}

export function getTimeline(projectId: string): TimelineStep[] {
  const branchIds = getActiveBranchIds(projectId);
  if (branchIds.length === 0) return [];

  const placeholders = branchIds.map(() => "?").join(",");
  const steps = db
    .prepare(
      `SELECT id, project_id, label, prompt, created_at FROM steps
       WHERE project_id = ? AND id IN (${placeholders})
       ORDER BY id ASC`,
    )
    .all(projectId, ...branchIds) as Array<{
    id: number;
    project_id: string;
    label: string;
    prompt: string | null;
    created_at: string;
  }>;

  return steps.map((step) => ({
    id: step.id,
    projectId: step.project_id,
    label: step.label,
    prompt: step.prompt,
    createdAt: step.created_at,
    receipts: getReceiptsForStep(step.id),
  }));
}

export function insertReceipt(
  stepId: number,
  projectId: string,
  role: AgentRole,
  accepted: boolean,
  code: string,
  message: string,
  meta?: {
    latencyMs?: number;
    usage?: Record<string, unknown>;
    timeInfo?: Record<string, unknown>;
  },
): Receipt {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO receipts (step_id, project_id, role, accepted, code, message, latency_ms, usage_json, time_info_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    stepId,
    projectId,
    role,
    accepted ? 1 : 0,
    code,
    message,
    meta?.latencyMs ?? null,
    meta?.usage ? JSON.stringify(meta.usage) : null,
    meta?.timeInfo ? JSON.stringify(meta.timeInfo) : null,
    now,
  );
  return {
    stepId,
    projectId,
    role,
    accepted,
    code,
    message,
    latencyMs: meta?.latencyMs,
    usage: meta?.usage as Receipt["usage"],
    timeInfo: meta?.timeInfo,
    createdAt: now,
  };
}

export function getReceiptsForStep(stepId: number): Receipt[] {
  const rows = db
    .prepare(
      `SELECT step_id, project_id, role, accepted, code, message, latency_ms, usage_json, time_info_json, created_at
       FROM receipts WHERE step_id = ? ORDER BY id ASC`,
    )
    .all(stepId) as Array<{
    step_id: number;
    project_id: string;
    role: AgentRole;
    accepted: number;
    code: string;
    message: string;
    latency_ms: number | null;
    usage_json: string | null;
    time_info_json: string | null;
    created_at: string;
  }>;

  return rows.map((row) => ({
    stepId: row.step_id,
    projectId: row.project_id,
    role: row.role,
    accepted: Boolean(row.accepted),
    code: row.code,
    message: row.message,
    latencyMs: row.latency_ms ?? undefined,
    usage: row.usage_json ? (JSON.parse(row.usage_json) as Receipt["usage"]) : undefined,
    timeInfo: row.time_info_json
      ? (JSON.parse(row.time_info_json) as Record<string, unknown>)
      : undefined,
    createdAt: row.created_at,
  }));
}

export function getCachedEffect<T>(kind: string, input: unknown): { output: T; reused: true } | null {
  const key = effectKey(kind, input);
  const row = db.prepare("SELECT output FROM effects WHERE key = ?").get(key) as
    | { output: string }
    | undefined;
  if (!row) return null;
  db.prepare("UPDATE effects SET reused = 1 WHERE key = ?").run(key);
  return { output: JSON.parse(row.output) as T, reused: true };
}

export function cacheEffect(
  kind: string,
  input: unknown,
  output: unknown,
  meta: { projectId?: string; stepId?: number; role?: AgentRole; reused?: boolean },
): void {
  const key = effectKey(kind, input);
  db.prepare(
    `INSERT INTO effects (key, project_id, step_id, kind, input, output, reused, role, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       output = excluded.output,
       project_id = COALESCE(excluded.project_id, effects.project_id),
       step_id = COALESCE(excluded.step_id, effects.step_id),
       role = COALESCE(excluded.role, effects.role),
       reused = CASE WHEN effects.reused = 1 OR excluded.reused = 1 THEN 1 ELSE 0 END`,
  ).run(
    key,
    meta.projectId ?? null,
    meta.stepId ?? null,
    kind,
    JSON.stringify(input),
    JSON.stringify(output),
    meta.reused ? 1 : 0,
    meta.role ?? null,
    new Date().toISOString(),
  );
}

export function getFlightRecorder(projectId: string, atStep?: number) {
  const branchIds = getActiveBranchIds(projectId);
  const head = getHeadStep(projectId);
  const selected = atStep ?? head;

  const visibleSteps = branchIds.filter((id) => id <= selected || branchIds.indexOf(id) <= branchIds.indexOf(selected));
  const maxStep = visibleSteps.length > 0 ? Math.max(...visibleSteps, selected) : selected;

  const receipts = db
    .prepare(
      `SELECT r.step_id, r.project_id, r.role, r.accepted, r.code, r.message,
              r.latency_ms, r.usage_json, r.time_info_json, r.created_at, s.label
       FROM receipts r
       JOIN steps s ON s.id = r.step_id
       WHERE r.project_id = ? AND r.step_id <= ?
       ORDER BY r.step_id DESC, r.id ASC
       LIMIT 24`,
    )
    .all(projectId, maxStep) as Array<{
    step_id: number;
    project_id: string;
    role: AgentRole;
    accepted: number;
    code: string;
    message: string;
    latency_ms: number | null;
    usage_json: string | null;
    time_info_json: string | null;
    created_at: string;
    label: string;
  }>;

  const effects = db
    .prepare(
      `SELECT kind, role, reused, created_at, step_id
       FROM effects WHERE project_id = ? AND step_id IS NOT NULL AND step_id <= ?
       ORDER BY step_id DESC LIMIT 24`,
    )
    .all(projectId, maxStep) as Array<{
    kind: string;
    role: string | null;
    reused: number;
    created_at: string;
    step_id: number;
  }>;

  return {
    projectId,
    headStep: head,
    selectedStep: selected,
    branchStepIds: branchIds,
    receipts: receipts
      .filter((r) => branchIds.includes(r.step_id))
      .map((r) => ({
        stepId: r.step_id,
        projectId: r.project_id,
        role: r.role,
        accepted: Boolean(r.accepted),
        code: r.code,
        message: r.message,
        latencyMs: r.latency_ms ?? undefined,
        usage: r.usage_json ? JSON.parse(r.usage_json) : undefined,
        timeInfo: r.time_info_json ? JSON.parse(r.time_info_json) : undefined,
        createdAt: r.created_at,
        stepLabel: r.label,
      })),
    effects: effects
      .filter((e) => branchIds.includes(e.step_id))
      .map((e) => ({
        kind: e.kind,
        role: e.role,
        reused: Boolean(e.reused),
        stepId: e.step_id,
        createdAt: e.created_at,
      })),
  };
}
