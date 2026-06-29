import type { PipelineStepId } from "./AgentPipelineView";

type StepStatus = "idle" | "running" | "done" | "cached";

const STEP_LABELS: Record<PipelineStepId, string> = {
  vision: "Vision",
  architect: "Architect",
  builder: "Builder",
  verifier: "Verifier",
  preview: "Preview",
};

const STEP_ORDER: PipelineStepId[] = ["vision", "architect", "builder", "verifier", "preview"];

const FALLBACK_MESSAGES = [
  "Applying your changes…",
  "Agents are working…",
  "Updating your site…",
  "Almost there…",
];

type PipelineStatusBarProps = {
  stepState: Record<PipelineStepId, StepStatus>;
  buildStatus: string | null;
  promptHint?: string;
};

export function pipelineStatusMessage(
  stepState: Record<PipelineStepId, StepStatus>,
  buildStatus: string | null,
): string {
  if (buildStatus) return buildStatus;

  const running = STEP_ORDER.find((id) => stepState[id] === "running");
  if (running) {
    const label = STEP_LABELS[running];
    const tasks: Record<PipelineStepId, string> = {
      vision: "Reading your prompt",
      architect: "Planning changes",
      builder: "Writing source files",
      verifier: "Running build verification",
      preview: "Starting preview server",
    };
    return `${label} — ${tasks[running]}…`;
  }

  const doneCount = STEP_ORDER.filter((id) => stepState[id] === "done" || stepState[id] === "cached").length;
  if (doneCount > 0 && doneCount < STEP_ORDER.length) {
    const next = STEP_ORDER.find((id) => stepState[id] === "idle");
    if (next) return `Waiting for ${STEP_LABELS[next]}…`;
  }

  return FALLBACK_MESSAGES[0]!;
}

export function PipelineStatusBar({ stepState, buildStatus, promptHint }: PipelineStatusBarProps) {
  const message = pipelineStatusMessage(stepState, buildStatus);

  return (
    <div className="pipeline-status-bar" role="status" aria-live="polite">
      <span className="pipeline-status-spinner" aria-hidden="true" />
      <div className="pipeline-status-copy">
        <span className="pipeline-status-message">{message}</span>
        {promptHint ? (
          <span className="pipeline-status-prompt">
            &ldquo;{promptHint.length > 56 ? `${promptHint.slice(0, 56)}…` : promptHint}&rdquo;
          </span>
        ) : null}
      </div>
      <div className="pipeline-status-steps" aria-hidden="true">
        {STEP_ORDER.map((id) => {
          const status = stepState[id];
          return (
            <span
              key={id}
              className={`pipeline-status-dot${status === "running" ? " is-running" : ""}${status === "done" || status === "cached" ? " is-done" : ""}`}
              title={STEP_LABELS[id]}
            />
          );
        })}
      </div>
    </div>
  );
}
