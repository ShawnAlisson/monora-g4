import type { BenchmarkLaneResult } from "@monora/core";

export type LaneRanking = {
  laneId: string;
  label: string;
  failed: boolean;
  tokens: number;
  latencyMs: number;
  latencyRank: number;
  tokenRank: number;
  /** 100 = fastest lane (bestLatency / latencyMs). */
  speedScorePct: number;
  /** 100 = fewest tokens (bestTokens / tokens). */
  tokenScorePct: number;
  /** +N% slower than fastest lane. */
  speedOverheadPct: number;
  /** +N% more tokens than leanest lane. */
  tokenOverheadPct: number;
};

function rankByMinValue(values: number[]): number[] {
  const ranks = new Array(values.length).fill(0);
  const sorted = values
    .map((value, index) => ({ value, index }))
    .filter((entry) => Number.isFinite(entry.value))
    .sort((a, b) => a.value - b.value);

  let rank = 1;
  for (let i = 0; i < sorted.length; ) {
    let j = i + 1;
    while (j < sorted.length && sorted[j]!.value === sorted[i]!.value) j++;
    for (let k = i; k < j; k++) ranks[sorted[k]!.index] = rank;
    rank = j + 1;
    i = j;
  }

  return ranks;
}

function scorePct(value: number, best: number): number {
  if (value <= 0 || best <= 0) return 0;
  return Math.round((best / value) * 100);
}

function overheadPct(value: number, best: number): number {
  if (best <= 0) return 0;
  return Math.max(0, Math.round((value / best - 1) * 100));
}

export function computeLaneRankings(lanes: BenchmarkLaneResult[]): LaneRanking[] {
  const ok = lanes.filter((l) => !l.error);
  const latencies = lanes.map((l) => (l.error ? Number.POSITIVE_INFINITY : l.latencyMs));
  const tokens = lanes.map((l) => (l.error ? Number.POSITIVE_INFINITY : l.usage.totalTokens));

  const bestLatency = ok.length > 0 ? Math.min(...ok.map((l) => l.latencyMs)) : 1;
  const bestTokens = ok.length > 0 ? Math.min(...ok.map((l) => l.usage.totalTokens)) : 1;

  const latencyRanks = rankByMinValue(latencies);
  const tokenRanks = rankByMinValue(tokens);
  const lastRank = ok.length > 0 ? Math.max(...latencyRanks.filter((r) => r > 0), 0) + 1 : lanes.length;

  return lanes.map((lane, i) => {
    const failed = Boolean(lane.error);
    const t = failed ? 0 : lane.usage.totalTokens;
    const l = failed ? 0 : lane.latencyMs;

    return {
      laneId: lane.laneId,
      label: lane.label,
      failed,
      tokens: t,
      latencyMs: l,
      latencyRank: failed ? lastRank : latencyRanks[i]!,
      tokenRank: failed ? lastRank : tokenRanks[i]!,
      speedScorePct: failed ? 0 : scorePct(l, bestLatency),
      tokenScorePct: failed ? 0 : scorePct(t, bestTokens),
      speedOverheadPct: failed ? 0 : overheadPct(l, bestLatency),
      tokenOverheadPct: failed ? 0 : overheadPct(t, bestTokens),
    };
  });
}

export function combineLaneResults(
  create: BenchmarkLaneResult[] | null,
  edit: BenchmarkLaneResult[] | null,
): BenchmarkLaneResult[] | null {
  if (!create || !edit) return null;
  const editByLane = new Map(edit.map((lane) => [lane.laneId, lane]));
  return create.map((c) => {
    const e = editByLane.get(c.laneId);
    if (!e || e.error) return { ...c, error: c.error ?? e?.error };
    if (c.error) return c;
    return {
      ...c,
      latencyMs: c.latencyMs + e.latencyMs,
      usage: {
        promptTokens: c.usage.promptTokens + e.usage.promptTokens,
        completionTokens: c.usage.completionTokens + e.usage.completionTokens,
        totalTokens: c.usage.totalTokens + e.usage.totalTokens,
      },
      phases: [...c.phases, ...e.phases],
    };
  });
}

export function formatDelta(pct: number): string {
  if (pct <= 0) return "best";
  return `+${pct}%`;
}
