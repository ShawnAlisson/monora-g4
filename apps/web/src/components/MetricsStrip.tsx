import type { AgentRole } from "@monora/core";

export type AgentMetric = {
  role: AgentRole;
  ms: number;
  reused: boolean;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  timeInfo?: Record<string, unknown>;
};

type MetricsStripProps = {
  metrics: AgentMetric[];
  agentState: Record<AgentRole, "idle" | "running" | "done" | "cached">;
  visible: boolean;
};

function tokensPerSec(tokens: number | undefined, ms: number) {
  if (!tokens || ms <= 0) return null;
  return Math.round((tokens / ms) * 1000);
}

function extractTokensPerSec(timeInfo?: Record<string, unknown>): number | null {
  if (!timeInfo) return null;
  const tps = timeInfo.tokens_per_second ?? timeInfo.tokensPerSecond;
  if (typeof tps === "number" && Number.isFinite(tps)) return Math.round(tps);
  return null;
}

export function MetricsStrip({ metrics, agentState, visible }: MetricsStripProps) {
  if (!visible && !metrics.some((m) => agentState[m.role] === "running")) return null;

  const totalMs = metrics.reduce((sum, m) => sum + (m.reused ? 0 : m.ms), 0);
  const totalTokens = metrics.reduce((sum, m) => sum + (m.usage?.totalTokens ?? 0), 0);

  return (
    <div className="metrics-strip" aria-live="polite">
      {(["vision", "architect", "builder"] as AgentRole[]).map((role) => {
        const metric = metrics.find((m) => m.role === role);
        const status = agentState[role];
        const running = status === "running";
        const cached = metric?.reused || status === "cached";
        const tps =
          extractTokensPerSec(metric?.timeInfo) ??
          tokensPerSec(metric?.usage?.totalTokens, metric?.ms ?? 0);

        return (
          <span
            key={role}
            className={`metric-dot status-${running ? "running" : cached ? "cached" : metric ? "done" : "idle"}`}
            title={
              running
                ? `${role} running…`
                : cached
                  ? `${role}: cached`
                  : metric
                    ? `${role}: ${metric.ms} ms${tps ? ` · ${tps} tok/s` : ""}`
                    : role
            }
          >
            <span className="metric-role">{role[0]}</span>
            {running ? (
              <span className="metric-value">…</span>
            ) : cached ? (
              <span className="metric-value">cache</span>
            ) : metric ? (
              <span className="metric-value">{metric.ms}ms</span>
            ) : null}
          </span>
        );
      })}
      {metrics.length > 0 ? (
        <span className="metric-summary">
          {totalMs > 0 ? `${totalMs} ms total` : null}
          {totalTokens > 0 ? ` · ${totalTokens} tokens` : null}
        </span>
      ) : null}
    </div>
  );
}
