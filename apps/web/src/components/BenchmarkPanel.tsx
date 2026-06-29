import type { BenchmarkLaneResult, BenchmarkRunResult } from "@monora/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  combineLaneResults,
  computeLaneRankings,
  formatDelta,
  type LaneRanking,
} from "./benchmarkRankings";

type BenchmarkConfig = {
  createPrompt: string;
  editPrompt: string;
  lanes: Array<{ id: string; label: string; memory: boolean }>;
  memory: { enabled: boolean; binaryFound: boolean };
  modalSetupHint?: string;
  providers: {
    cerebras: { configured: boolean; model: string };
    modal: { configured: boolean; model: string };
  };
};

type BenchmarkPanelProps = {
  open: boolean;
  onClose: () => void;
};

type ViewTab = "create" | "edit" | "overall";

function SpecCard({ title, text }: { title: string; text: string }) {
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const bodyRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;

    const measure = () => {
      if (expanded) return;
      setOverflows(el.scrollHeight > el.clientHeight + 1);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, expanded]);

  const showToggle = overflows || expanded;

  return (
    <article className="bench-spec-card">
      <h4>{title}</h4>
      <p ref={bodyRef} className={expanded ? "bench-spec-body is-expanded" : "bench-spec-body is-clamped"}>
        {text}
      </p>
      {showToggle ? (
        <button
          type="button"
          className="bench-spec-more"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "Less" : "More"}
        </button>
      ) : null}
    </article>
  );
}

function rankClass(rank: number, failed: boolean): string {
  if (failed) return "bench-rank bench-rank--fail";
  if (rank === 1) return "bench-rank bench-rank--first";
  if (rank === 2) return "bench-rank bench-rank--second";
  if (rank === 3) return "bench-rank bench-rank--third";
  return "bench-rank";
}

function LaneCard({
  lane,
  ranking,
  running,
  usesMemory,
}: {
  lane: BenchmarkLaneResult | null;
  ranking: LaneRanking | null;
  running: boolean;
  usesMemory: boolean;
}) {
  const label = lane?.label ?? "—";
  const html = lane?.html;
  const error = lane?.error;

  return (
    <article
      className={`bench-lane${usesMemory ? " bench-lane--memory" : ""}${ranking?.latencyRank === 1 && !ranking.failed ? " bench-lane--winner" : ""}`}
    >
      {ranking && !running ? (
        <div className="bench-lane-rankbar">
          <div className="bench-lane-dual-rank">
            <span className={rankClass(ranking.latencyRank, ranking.failed)} title="Latency rank">
              #{ranking.failed ? "—" : ranking.latencyRank}
              <small>speed</small>
            </span>
            <span className={rankClass(ranking.tokenRank, ranking.failed)} title="Token rank">
              #{ranking.failed ? "—" : ranking.tokenRank}
              <small>tok</small>
            </span>
          </div>
          {!ranking.failed ? (
            <div className="bench-lane-rankmetrics">
              <span className="bench-rank-metric bench-rank-metric--latency">
                <strong>{ranking.speedScorePct}%</strong>
                <span>speed</span>
                <em>{formatDelta(ranking.speedOverheadPct)}</em>
              </span>
              <span className="bench-rank-metric bench-rank-metric--tokens">
                <strong>{ranking.tokenScorePct}%</strong>
                <span>tokens</span>
                <em>{formatDelta(ranking.tokenOverheadPct)}</em>
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      <header className="bench-lane-header">
        <div className="bench-lane-title">
          <h3>{label}</h3>
          {/* {usesMemory ? <span className="topbar-pill bench-memory-pill">Monora memory</span> : null} */}
        </div>
        {lane ? (
          <span className="bench-lane-stats">
            {lane.error ? (
              <span className="bench-stat bench-stat--error">failed</span>
            ) : (
              <>
                <span className="bench-stat">{lane.latencyMs.toLocaleString()} ms</span>
                <span className="bench-stat">{lane.usage.totalTokens.toLocaleString()} tok</span>
              </>
            )}
          </span>
        ) : running ? (
          <span className="bench-stat">running…</span>
        ) : null}
      </header>

      {lane && !error && lane.phases.length > 0 ? (
        <div className="bench-phases">
          {lane.phases.map((p) => (
            <span key={p.name} className="bench-phase">
              {p.name} {p.latencyMs}ms{p.totalTokens ? ` · ${p.totalTokens}t` : ""}
            </span>
          ))}
        </div>
      ) : null}

      <div className="bench-lane-preview">
        {error ? (
          <p className="bench-error">{error}</p>
        ) : html ? (
          <iframe title={label} srcDoc={html} className="bench-frame" sandbox="allow-scripts allow-same-origin" />
        ) : lane ? (
          <div className="bench-appmodel-ok">
            <p className="bench-appmodel-ok-title">Pipeline complete</p>
            <p className="bench-appmodel-ok-flow">{lane.phases.map((p) => p.name).join(" → ")}</p>
            <dl className="bench-appmodel-ok-stats">
              <div>
                <dt>Latency</dt>
                <dd>{lane.latencyMs.toLocaleString()} ms</dd>
              </div>
              <div>
                <dt>Tokens</dt>
                <dd>{lane.usage.totalTokens.toLocaleString()}</dd>
              </div>
            </dl>
          </div>
        ) : running ? (
          <p className="bench-placeholder">Generating…</p>
        ) : (
          <p className="bench-placeholder">Waiting to run</p>
        )}
      </div>
    </article>
  );
}

type LeaderboardMode = "latency" | "tokens";

function Leaderboard({
  rankings,
  title,
  mode,
}: {
  rankings: LaneRanking[];
  title: string;
  mode: LeaderboardMode;
}) {
  const sorted = [...rankings]
    .filter((r) => !r.failed)
    .sort((a, b) =>
      mode === "latency" ? a.latencyRank - b.latencyRank : a.tokenRank - b.tokenRank,
    );

  if (sorted.length === 0) return null;

  const leader = sorted[0]!;
  const rankOf = (r: LaneRanking) => (mode === "latency" ? r.latencyRank : r.tokenRank);
  const scoreOf = (r: LaneRanking) => (mode === "latency" ? r.speedScorePct : r.tokenScorePct);
  const overheadOf = (r: LaneRanking) =>
    mode === "latency" ? r.speedOverheadPct : r.tokenOverheadPct;

  return (
    <section className="bench-leaderboard" aria-label={`${title} rankings`}>
      <div className="bench-leaderboard-head">
        <h4>{title}</h4>
        <p className="bench-leaderboard-note">
          {mode === "latency"
            ? "Ranked by latency · 100% = fastest"
            : "Ranked by tokens · 100% = fewest"}
        </p>
      </div>
      <ol className="bench-leaderboard-list">
        {sorted.map((r) => {
          const rank = rankOf(r);
          return (
            <li key={r.laneId} className={`bench-leaderboard-item${rank === 1 ? " is-winner" : ""}`}>
              <span className={rankClass(rank, false)}>#{rank}</span>
              <div className="bench-leaderboard-body">
                <strong>{r.label}</strong>
                <span className="bench-leaderboard-stats">
                  {r.latencyMs.toLocaleString()} ms · {r.tokens.toLocaleString()} tokens
                </span>
              </div>
              <div className="bench-leaderboard-pcts">
                <span
                  className={`bench-pct ${mode === "latency" ? "bench-pct--latency" : "bench-pct--tokens"}`}
                >
                  <b>{scoreOf(r)}%</b>
                  <small>{mode === "latency" ? "speed" : "tokens"}</small>
                </span>
                <span className="bench-leaderboard-overhead">{formatDelta(overheadOf(r))}</span>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="bench-leaderboard-winner">
        Winner: <strong>{leader.label}</strong>
        {mode === "latency"
          ? ` — ${leader.latencyMs.toLocaleString()} ms`
          : ` — ${leader.tokens.toLocaleString()} tokens`}
      </p>
    </section>
  );
}

export function BenchmarkPanel({ open, onClose }: BenchmarkPanelProps) {
  const [config, setConfig] = useState<BenchmarkConfig | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [createLanes, setCreateLanes] = useState<BenchmarkLaneResult[] | null>(null);
  const [editLanes, setEditLanes] = useState<BenchmarkLaneResult[] | null>(null);
  const [activeTab, setActiveTab] = useState<ViewTab>("create");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    void fetch("/api/benchmark/config")
      .then((r) => r.json())
      .then((data) => setConfig(data as BenchmarkConfig))
      .catch(() => setError("Failed to load benchmark config"));
  }, [open]);

  const runPhase = useCallback(
    async (phase: "create" | "edit") => {
      setRunning(true);
      setError(null);
      setActiveTab(phase);
      if (phase === "create") setCreateLanes(null);
      else setEditLanes(null);

      try {
        const res = await fetch("/api/benchmark/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phase, sessionId: phase === "edit" ? sessionId : undefined }),
        });
        const data = (await res.json()) as BenchmarkRunResult & { error?: string };
        if (!res.ok) throw new Error(data.error ?? "Benchmark failed");

        setSessionId(data.sessionId);
        if (phase === "create") setCreateLanes(data.lanes);
        else setEditLanes(data.lanes);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setRunning(false);
      }
    },
    [sessionId],
  );

  const overallLanes = useMemo(
    () => combineLaneResults(createLanes, editLanes),
    [createLanes, editLanes],
  );

  const activeLanes =
    activeTab === "create" ? createLanes : activeTab === "edit" ? editLanes : overallLanes;

  const rankings = useMemo(
    () => (activeLanes ? computeLaneRankings(activeLanes) : []),
    [activeLanes],
  );

  const rankingByLaneId = useMemo(
    () => new Map(rankings.map((r) => [r.laneId, r])),
    [rankings],
  );

  if (!open) return null;

  const laneOrder = config?.lanes ?? [];

  return (
    <div
      className="benchmark-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Benchmark"
      onClick={() => {
        if (!running) onClose();
      }}
    >
      <div className="benchmark-shell" onClick={(e) => e.stopPropagation()}>
        <header className="benchmark-header">
          <div className="benchmark-header-brand">
            <img src="/monora.svg" alt="" className="benchmark-logo" aria-hidden="true" />
            <div>
              <h2>Benchmark</h2>
              {/* <p className="benchmark-sub">Same spec · same edits · fair token comparison</p> */}
            </div>
          </div>
          <div className="benchmark-header-actions">
            <button type="button" className="ghost" disabled={running} onClick={() => void runPhase("create")}>
              Run create
            </button>
            <button
              type="button"
              className="primary"
              disabled={running || !sessionId}
              onClick={() => void runPhase("edit")}
            >
              Run edit
            </button>
            <button
              type="button"
              className="icon-action inspector-close"
              aria-label="Close benchmark"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </header>

        <div className="benchmark-toolbar">
          <div className="inspector-tabs" role="tablist" aria-label="Benchmark phase">
            <button
              type="button"
              role="tab"
              className={`inspector-tab${activeTab === "create" ? " is-active" : ""}`}
              aria-selected={activeTab === "create"}
              onClick={() => setActiveTab("create")}
            >
              Create
            </button>
            <button
              type="button"
              role="tab"
              className={`inspector-tab${activeTab === "edit" ? " is-active" : ""}`}
              aria-selected={activeTab === "edit"}
              onClick={() => setActiveTab("edit")}
              disabled={!createLanes}
            >
              Edit
            </button>
            <button
              type="button"
              role="tab"
              className={`inspector-tab${activeTab === "overall" ? " is-active" : ""}`}
              aria-selected={activeTab === "overall"}
              onClick={() => setActiveTab("overall")}
              disabled={!createLanes || !editLanes}
            >
              Overall
            </button>
          </div>

          {config ? (
            <div className="benchmark-provider-pills">
              <span className={`topbar-pill${config.providers.cerebras.configured ? " bench-pill--ok" : " bench-pill--warn"}`}>
                Cerebras {config.providers.cerebras.configured ? "✓" : "✗"}
              </span>
              <span className={`topbar-pill${config.providers.modal.configured ? " bench-pill--ok" : " bench-pill--warn"}`}>
                Modal {config.providers.modal.configured ? "✓" : "✗"}
              </span>
              <span className={`topbar-pill${config.memory.enabled ? " bench-pill--ok" : " bench-pill--warn"}`}>
                Memory {config.memory.enabled ? "✓" : "✗"}
              </span>
            </div>
          ) : null}
        </div>

        <div className="benchmark-body">
          {config ? (
            <div className="benchmark-specs">
              <SpecCard title="Create spec" text={config.createPrompt} />
              <SpecCard title="Edit spec" text={config.editPrompt} />
            </div>
          ) : null}

          {error ? <p className="bench-banner bench-banner--error">{error}</p> : null}

          {activeLanes && rankings.length > 0 ? (
            <div className="benchmark-leaderboards">
              <Leaderboard
                rankings={rankings}
                mode="latency"
                title={
                  activeTab === "create"
                    ? "Create · speed"
                    : activeTab === "edit"
                      ? "Edit · speed"
                      : "Overall · speed"
                }
              />
              <Leaderboard
                rankings={rankings}
                mode="tokens"
                title={
                  activeTab === "create"
                    ? "Create · tokens"
                    : activeTab === "edit"
                      ? "Edit · tokens"
                      : "Overall · tokens"
                }
              />
            </div>
          ) : null}

          <div className="benchmark-grid">
            {laneOrder.map((meta, i) => (
              <LaneCard
                key={meta.id}
                lane={activeLanes?.[i] ?? null}
                ranking={rankingByLaneId.get(activeLanes?.[i]?.laneId ?? meta.id) ?? null}
                running={running && !activeLanes}
                usesMemory={meta.memory}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
