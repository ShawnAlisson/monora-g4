import { useEffect, useRef } from "react";

type NewProjectModalProps = {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string) => void;
};

export function NewProjectModal({ open, onClose, onCreate }: NewProjectModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef("Untitled App");

  useEffect(() => {
    if (!open) return;
    nameRef.current = "Untitled App";
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  function handleCreate() {
    const trimmed = nameRef.current.trim();
    onCreate(trimmed || "Untitled App");
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal new-project-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-project-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="new-project-header">
          <h2 id="new-project-title">New project</h2>
        </header>

        <label htmlFor="new-project-name" className="new-project-label">
          Project name
        </label>
        <input
          ref={inputRef}
          id="new-project-name"
          type="text"
          className="new-project-input"
          defaultValue="Untitled App"
          autoComplete="off"
          onChange={(e) => {
            nameRef.current = e.target.value;
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleCreate();
          }}
        />

        <div className="new-project-actions">
          <button type="button" className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={handleCreate}>
            Create
          </button>
        </div>
      </div>
    </div>
  );
}
