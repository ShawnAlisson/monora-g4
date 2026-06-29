import { useEffect, useState } from "react";

type FlightReceipt = {
  stepId: number;
  role: string;
  accepted: boolean;
  code: string;
  message: string;
  latencyMs?: number;
  stepLabel: string;
  createdAt: string;
};

type FlightEffect = {
  kind: string;
  role: string | null;
  reused: boolean;
  stepId: number;
};

type LogEntry = {
  id: string;
  time: string;
  level: "info" | "warn" | "error" | "success";
  message: string;
};

type GeneratedFile = {
  path: string;
  size: number;
};

type InspectorPanelProps = {
  open: boolean;
  projectId: string | null;
  stepId: number;
  flight: { receipts: FlightReceipt[]; effects: FlightEffect[] } | null;
  logs: LogEntry[];
  onClose: () => void;
  onOpenSettings: () => void;
};

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  return `${(size / 1024).toFixed(1)} KB`;
}

async function fetchProjectFiles(projectId: string, step: number): Promise<GeneratedFile[]> {
  const res = await fetch(`/api/projects/${projectId}/files?step=${step}`);
  if (!res.ok) return [];
  const data = (await res.json()) as { files?: GeneratedFile[] };
  return data.files ?? [];
}

async function fetchFileContent(projectId: string, step: number, path: string): Promise<string | null> {
  const q = new URLSearchParams({ step: String(step), path });
  const res = await fetch(`/api/projects/${projectId}/files/content?${q}`);
  if (!res.ok) return null;
  const data = (await res.json()) as { content?: string };
  return data.content ?? null;
}

export function InspectorPanel({
  open,
  projectId,
  stepId,
  flight,
  logs,
  onClose,
  onOpenSettings,
}: InspectorPanelProps) {
  const [tab, setTab] = useState<"flight" | "logs" | "files">("flight");
  const [files, setFiles] = useState<GeneratedFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [filesError, setFilesError] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<string | null>(null);
  const [contentLoading, setContentLoading] = useState(false);

  useEffect(() => {
    if (!open || !projectId || tab !== "files") return;

    let cancelled = false;
    setFilesLoading(true);
    setFilesError(null);
    setSelectedPath(null);
    setFileContent(null);

    void fetchProjectFiles(projectId, stepId)
      .then((list) => {
        if (cancelled) return;
        setFiles(list);
        if (list.length === 0) setFilesError("No generated files yet.");
      })
      .catch(() => {
        if (!cancelled) setFilesError("Could not load project files.");
      })
      .finally(() => {
        if (!cancelled) setFilesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, projectId, stepId, tab]);

  useEffect(() => {
    if (!projectId || !selectedPath) {
      setFileContent(null);
      return;
    }

    let cancelled = false;
    setContentLoading(true);

    void fetchFileContent(projectId, stepId, selectedPath)
      .then((content) => {
        if (!cancelled) setFileContent(content);
      })
      .catch(() => {
        if (!cancelled) setFileContent(null);
      })
      .finally(() => {
        if (!cancelled) setContentLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [projectId, stepId, selectedPath]);

  return (
    <aside className={`inspector-panel${open ? " is-open" : ""}`} aria-label="Inspector" aria-hidden={!open}>
      <div className="inspector-header">
        <div className="inspector-tabs" role="tablist">
          {(
            [
              ["flight", "Flight"],
              ["logs", "Logs"],
              ["files", "Files"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`inspector-tab${tab === id ? " is-active" : ""}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="icon-action inspector-close" aria-label="Close inspector" onClick={onClose}>
          ×
        </button>
      </div>

      <div className="inspector-body">
        {tab === "flight" ? (
          <div className="inspector-pane">
            <section className="inspector-section">
              <h4>Agent receipts</h4>
              {!flight || flight.receipts.length === 0 ? (
                <p className="muted">No receipts for this step.</p>
              ) : (
                <ul className="flight-list">
                  {flight.receipts.map((r, i) => (
                    <li key={`${r.stepId}-${r.role}-${i}`}>
                      <span className={`flight-role ${r.accepted ? "ok" : "fail"}`}>{r.role}</span>
                      <span className="flight-step" title={r.message}>
                        {r.stepLabel}
                      </span>
                      {r.latencyMs != null ? <span className="flight-ms">{r.latencyMs} ms</span> : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="inspector-section">
              <h4>Effect cache</h4>
              {!flight || flight.effects.length === 0 ? (
                <p className="muted">No cached effects.</p>
              ) : (
                <ul className="flight-list">
                  {flight.effects.map((e, i) => (
                    <li key={`${e.stepId}-${e.kind}-${i}`}>
                      <span className="flight-role">{e.kind}</span>
                      <span className="flight-step">{e.reused ? "cache hit" : "fresh"}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}

        {tab === "logs" ? (
          <div className="inspector-pane">
            {logs.length === 0 ? (
              <p className="muted">No logs yet. Generate or edit to see activity.</p>
            ) : (
              <ul className="log-list">
                {logs.map((entry) => (
                  <li key={entry.id} className={`log-entry log-${entry.level}`}>
                    <time className="log-time">{entry.time}</time>
                    <span className="log-message">{entry.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        {tab === "files" ? (
          <div className="inspector-pane inspector-pane--files">
            {filesLoading ? (
              <p className="muted">Loading files…</p>
            ) : filesError ? (
              <p className="muted">{filesError}</p>
            ) : (
              <>
                <ul className="file-list file-tree">
                  {files.map((file) => (
                    <li key={file.path}>
                      <button
                        type="button"
                        className={`file-tree-item${selectedPath === file.path ? " is-selected" : ""}`}
                        onClick={() => setSelectedPath(file.path)}
                      >
                        <code>{file.path}</code>
                        <span className="file-meta">{formatBytes(file.size)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {selectedPath ? (
                  <section className="file-preview">
                    <header className="file-preview-header">
                      <code>{selectedPath}</code>
                    </header>
                    {contentLoading ? (
                      <p className="muted file-preview-empty">Loading…</p>
                    ) : fileContent != null ? (
                      <pre className="file-preview-content">
                        <code>{fileContent}</code>
                      </pre>
                    ) : (
                      <p className="muted file-preview-empty">Could not read file.</p>
                    )}
                  </section>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </div>

      <footer className="inspector-footer">
        <button type="button" className="inspector-settings-btn" onClick={onOpenSettings}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />
            <path d="M16.2 12.1a1.3 1.3 0 0 0 .26 1.43l.05.05a1.41 1.41 0 1 1-2 2l-.05-.05a1.3 1.3 0 0 0-1.43-.26 1.3 1.3 0 0 0-.79 1.19v.14a1.41 1.41 0 1 1-2.82 0v-.07a1.3 1.3 0 0 0-.85-1.19 1.3 1.3 0 0 0-1.43.26l-.05.05a1.41 1.41 0 1 1-2-2l.05-.05a1.3 1.3 0 0 0 .26-1.43 1.3 1.3 0 0 0-1.19-.79h-.14a1.41 1.41 0 1 1 0-2.82h.07a1.3 1.3 0 0 0 1.19-.85 1.3 1.3 0 0 0-.26-1.43l-.05-.05a1.41 1.41 0 1 1 2-2l.05.05a1.3 1.3 0 0 0 1.43.26 1.3 1.3 0 0 0 .79-1.19v-.14a1.41 1.41 0 1 1 2.82 0v.07a1.3 1.3 0 0 0 .85 1.19 1.3 1.3 0 0 0 1.43-.26l.05-.05a1.41 1.41 0 1 1 2 2l-.05.05a1.3 1.3 0 0 0-.26 1.43 1.3 1.3 0 0 0 1.19.79h.14a1.41 1.41 0 1 1 0 2.82h-.07a1.3 1.3 0 0 0-1.19.85Z" />
          </svg>
          Settings
        </button>
      </footer>
    </aside>
  );
}
