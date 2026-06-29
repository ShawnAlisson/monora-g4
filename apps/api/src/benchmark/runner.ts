import { randomUUID } from "node:crypto";
import type { AppModel } from "@monora/core";
import {
  BENCHMARK_CREATE_PROMPT,
  BENCHMARK_EDIT_PROMPT,
  BENCHMARK_LANES,
  type BenchmarkLaneId,
  type BenchmarkLaneResult,
  type BenchmarkRunResult,
} from "@monora/core";
import { benchmarkAppModelCreate, benchmarkAppModelEdit } from "./appModel.js";
import { resolveProvider } from "../llm/providers.js";
import { getMemoryStatus } from "../memory/codebaseMemory.js";

type LaneState = {
  html: string | null;
  model: AppModel | null;
};

type Session = {
  id: string;
  createPrompt: string;
  editPrompt: string;
  lanes: Record<BenchmarkLaneId, LaneState>;
  lastCreate: BenchmarkRunResult | null;
  lastEdit: BenchmarkRunResult | null;
};

const sessions = new Map<string, Session>();

function emptyLaneState(): LaneState {
  return { html: null, model: null };
}

function newSession(): Session {
  const id = randomUUID();
  const lanes = Object.fromEntries(BENCHMARK_LANES.map((l) => [l.id, emptyLaneState()])) as Record<
    BenchmarkLaneId,
    LaneState
  >;
  const session: Session = {
    id,
    createPrompt: BENCHMARK_CREATE_PROMPT,
    editPrompt: BENCHMARK_EDIT_PROMPT,
    lanes,
    lastCreate: null,
    lastEdit: null,
  };
  sessions.set(id, session);
  return session;
}

export function getBenchmarkSession(id: string): Session | null {
  return sessions.get(id) ?? null;
}

async function runLane(
  laneId: BenchmarkLaneId,
  phase: "create" | "edit",
  session: Session,
): Promise<BenchmarkLaneResult> {
  const meta = BENCHMARK_LANES.find((l) => l.id === laneId)!;
  const prompt = phase === "create" ? session.createPrompt : session.editPrompt;

  try {
    const provider = resolveProvider(meta.provider);

    if (phase === "create") {
      const result = await benchmarkAppModelCreate(provider, prompt);
      session.lanes[laneId].model = result.model;
      session.lanes[laneId].html = result.html;
      return {
        laneId,
        label: meta.label,
        html: result.html,
        latencyMs: result.latencyMs,
        usage: result.usage,
        phases: result.phases,
        memory: meta.memory
          ? { source: "full", totalComponents: Object.keys(result.model.components).length }
          : undefined,
      };
    }

    const priorModel = session.lanes[laneId].model;
    if (!priorModel) throw new Error("Run create benchmark first for this lane");

    const result = await benchmarkAppModelEdit(provider, prompt, priorModel, { useMemory: meta.memory });
    session.lanes[laneId].model = result.model;
    session.lanes[laneId].html = result.html;
    return {
      laneId,
      label: meta.label,
      html: result.html,
      latencyMs: result.latencyMs,
      usage: result.usage,
      phases: result.phases,
      memory: result.memory,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      laneId,
      label: meta.label,
      html: session.lanes[laneId].html,
      latencyMs: 0,
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      phases: [],
      error: message,
    };
  }
}

export async function runBenchmark(
  phase: "create" | "edit",
  sessionId?: string,
): Promise<BenchmarkRunResult> {
  const session = sessionId ? sessions.get(sessionId) : undefined;
  if (phase === "edit" && !session) {
    throw new Error("sessionId required for edit benchmark — run create first");
  }
  const active = session ?? newSession();

  const startedAt = new Date().toISOString();
  const lanes = await Promise.all(BENCHMARK_LANES.map((l) => runLane(l.id, phase, active)));
  const finishedAt = new Date().toISOString();

  const result: BenchmarkRunResult = {
    sessionId: active.id,
    phase,
    createPrompt: active.createPrompt,
    editPrompt: active.editPrompt,
    lanes,
    startedAt,
    finishedAt,
  };

  if (phase === "create") active.lastCreate = result;
  else active.lastEdit = result;

  return result;
}

export function getBenchmarkConfig() {
  const memory = getMemoryStatus();
  return {
    createPrompt: BENCHMARK_CREATE_PROMPT,
    editPrompt: BENCHMARK_EDIT_PROMPT,
    lanes: BENCHMARK_LANES.map((l) => ({ id: l.id, label: l.label, memory: l.memory })),
    memory: {
      enabled: memory.enabled,
      binaryFound: memory.binaryFound,
    },
  };
}
