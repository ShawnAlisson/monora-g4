import type { AgentRole } from "@monora/core";

export type PipelineStepId = AgentRole | "verifier" | "preview";

const STEPS: { id: PipelineStepId; label: string; tasks: string[] }[] = [
  { id: "vision", label: "Vision", tasks: ["Reading your prompt", "Analyzing layout intent", "Extracting design cues"] },
  { id: "architect", label: "Architect", tasks: ["Planning structure", "Writing implementation plan", "Mapping pages"] },
  { id: "builder", label: "Builder", tasks: ["Writing source files", "Applying patches", "Linking routes"] },
  { id: "verifier", label: "Verifier", tasks: ["Running next build", "Fixing TypeScript errors", "Validating output"] },
  { id: "preview", label: "Preview", tasks: ["Syncing snapshot", "Starting dev server", "Loading canvas"] },
];

type StepStatus = "idle" | "running" | "done" | "cached";

type AgentPipelineViewProps = {
  stepState: Record<PipelineStepId, StepStatus>;
  buildStatus: string | null;
  promptHint?: string;
};

function statusLabel(status: StepStatus): string {
  if (status === "running") return "Working…";
  if (status === "cached") return "Cached";
  if (status === "done") return "Done";
  return "Waiting";
}

export function AgentPipelineView({ stepState, buildStatus, promptHint }: AgentPipelineViewProps) {
  const runningIndex = STEPS.findIndex((a) => stepState[a.id] === "running");
  const activeIndex = runningIndex >= 0 ? runningIndex : STEPS.findIndex((a) => stepState[a.id] === "idle");

  return (
    <div className="agent-pipeline" aria-live="polite" aria-label="Generation in progress">
      <div className="agent-pipeline-glow" aria-hidden="true" />
      <p className="agent-pipeline-eyebrow">Monora agents</p>
      <h2 className="agent-pipeline-title">Building your app</h2>
      {promptHint ? (
        <p className="agent-pipeline-prompt">&ldquo;{promptHint.length > 72 ? `${promptHint.slice(0, 72)}…` : promptHint}&rdquo;</p>
      ) : null}

      <ol className="agent-pipeline-steps">
        {STEPS.map((agent, index) => {
          const status = stepState[agent.id];
          const isRunning = status === "running";
          const isDone = status === "done" || status === "cached";
          const isCached = status === "cached";
          const isActive = isRunning || (activeIndex === index && !isDone);
          const taskText = isRunning
            ? agent.tasks[1] ?? agent.tasks[0]!
            : isDone
              ? "Complete"
              : `Waiting for ${agent.label.toLowerCase()}…`;

          return (
            <li
              key={agent.id}
              className={`agent-pipeline-step${isRunning ? " is-running" : ""}${isDone ? " is-done" : ""}${isActive ? " is-active" : ""}`}
            >
              <div className="agent-pipeline-step-icon" aria-hidden="true">
                {isDone ? (
                  <svg viewBox="0 0 20 20" className="agent-check">
                    <path d="M16.5 5.5 8 14 3.5 9.5" />
                  </svg>
                ) : isRunning ? (
                  <span className="agent-spinner" />
                ) : (
                  <span className="agent-dot" />
                )}
              </div>
              <div className="agent-pipeline-step-body">
                <div className="agent-pipeline-step-head">
                  <span className="agent-pipeline-step-name">{agent.label}</span>
                  <span className={`agent-pipeline-step-status${isRunning ? " is-running" : ""}`}>
                    {statusLabel(status)}
                  </span>
                </div>
                <p className="agent-pipeline-step-task">{taskText}</p>
              </div>
              {index < STEPS.length - 1 ? <div className="agent-pipeline-connector" aria-hidden="true" /> : null}
            </li>
          );
        })}
      </ol>

      {buildStatus ? (
        <div className="agent-pipeline-build">
          <span className="agent-pipeline-build-dot" aria-hidden="true" />
          <span>{buildStatus}</span>
        </div>
      ) : null}
    </div>
  );
}
