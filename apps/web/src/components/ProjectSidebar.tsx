import type { Project } from "@monora/core";
import { useEffect, useRef, useState } from "react";
import { MonoraLogo } from "./MonoraLogo";
import { NewProjectModal } from "./NewProjectModal";

type ProjectSidebarProps = {
  collapsed: boolean;
  project: Project | null;
  projects: Project[];
  onClose: () => void;
  onSelectProject: (project: Project) => void;
  onCreateProject: (name?: string) => void;
  onRenameProject: (id: string, name: string) => void;
  onDeleteProject: (id: string) => void;
};

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const now = Date.now();
  const diffMs = now - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function ProjectSidebar({
  collapsed,
  project,
  projects,
  onClose,
  onSelectProject,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
}: ProjectSidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showNewProject, setShowNewProject] = useState(false);
  const editInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  function startRename(p: Project) {
    setEditingId(p.id);
    setEditName(p.name);
    setConfirmDeleteId(null);
  }

  function commitRename(id: string) {
    const trimmed = editName.trim();
    if (trimmed) onRenameProject(id, trimmed);
    setEditingId(null);
  }

  function cancelRename() {
    setEditingId(null);
  }

  return (
    <>
      <aside
        className={`project-sidebar${collapsed ? " is-collapsed" : ""}`}
        aria-label="Projects"
        aria-hidden={collapsed}
      >
        <div className="project-sidebar-header">
          <MonoraLogo className="project-sidebar-logo" />
          <button type="button" className="icon-action project-sidebar-close" aria-label="Close projects" onClick={onClose}>
            ×
          </button>
        </div>

        <ul className="project-list">
          {projects.length === 0 ? (
            <li className="project-empty">No projects yet</li>
          ) : (
            projects.map((p) => {
              const isActive = project?.id === p.id;
              const isEditing = editingId === p.id;
              const isConfirming = confirmDeleteId === p.id;

              return (
                <li key={p.id} className={`project-item${isActive ? " is-active" : ""}`}>
                  {isConfirming ? (
                    <div className="project-confirm">
                      <p>
                        Delete <strong>{p.name}</strong>? This cannot be undone.
                      </p>
                      <div className="project-confirm-actions">
                        <button type="button" className="ghost" onClick={() => setConfirmDeleteId(null)}>
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="danger"
                          onClick={() => {
                            onDeleteProject(p.id);
                            setConfirmDeleteId(null);
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ) : isEditing ? (
                    <input
                      ref={editInputRef}
                      className="project-rename-input"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitRename(p.id);
                        if (e.key === "Escape") cancelRename();
                      }}
                      onBlur={() => commitRename(p.id)}
                    />
                  ) : (
                    <>
                      <button
                        type="button"
                        className="project-select"
                        onClick={() => onSelectProject(p)}
                        onDoubleClick={() => startRename(p)}
                      >
                        <span className="project-name">{p.name}</span>
                        <span className="project-time">{formatRelativeTime(p.updatedAt)}</span>
                      </button>
                      <div className="project-actions">
                        <button
                          type="button"
                          className="project-action"
                          aria-label={`Rename ${p.name}`}
                          title="Rename"
                          onClick={() => startRename(p)}
                        >
                          <svg viewBox="0 0 20 20" aria-hidden="true">
                            <path d="M13.5 3.5 16.5 6.5 7 16H4v-3L13.5 3.5Z" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="project-action danger"
                          aria-label={`Delete ${p.name}`}
                          title="Delete"
                          onClick={() => setConfirmDeleteId(p.id)}
                        >
                          <svg viewBox="0 0 20 20" aria-hidden="true">
                            <path d="M5 6h10M8 6V4.5h4V6M7 6v9.5h6V6" />
                          </svg>
                        </button>
                      </div>
                    </>
                  )}
                </li>
              );
            })
          )}
        </ul>

        <footer className="project-sidebar-footer">
          <button type="button" className="project-new-btn" onClick={() => setShowNewProject(true)}>
            + New project
          </button>
        </footer>
      </aside>

      <NewProjectModal
        open={showNewProject}
        onClose={() => setShowNewProject(false)}
        onCreate={(name) => {
          setShowNewProject(false);
          onCreateProject(name);
        }}
      />
    </>
  );
}
