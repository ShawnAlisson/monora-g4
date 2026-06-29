import { useEffect, useRef, useState } from "react";

export type BranchSummary = {
  headStepId: number;
  label: string;
  stepCount: number;
  forkAtStepId: number | null;
  isActive: boolean;
};

type BranchMenuProps = {
  branches: BranchSummary[];
  onSelect: (headStepId: number) => void;
};

export function BranchMenu({ branches, onSelect }: BranchMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function handleSelect(headStepId: number, isActive: boolean) {
    if (!isActive) onSelect(headStepId);
    setOpen(false);
  }

  return (
    <div className="branch-menu" ref={rootRef}>
      <button
        type="button"
        className={`composer-icon branch-menu-trigger${open ? " is-open" : ""}`}
        aria-label="Switch branch"
        title="Switch branch"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M6.5 4.5h7M6.5 10h4M6.5 15.5h7" />
          <path d="M13.5 8.5v7M13.5 8.5 16 11M13.5 8.5 11 11" />
        </svg>
      </button>

      {open ? (
        <ul className="branch-menu-dropdown" role="listbox" aria-label="Branches">
          {branches.map((branch) => (
            <li key={branch.headStepId} role="none">
              <button
                type="button"
                role="option"
                aria-selected={branch.isActive}
                className={`branch-menu-item${branch.isActive ? " is-active" : ""}`}
                title={
                  branch.forkAtStepId
                    ? `Forked at step ${branch.forkAtStepId} · ${branch.stepCount} steps`
                    : `${branch.stepCount} steps`
                }
                onClick={() => handleSelect(branch.headStepId, branch.isActive)}
              >
                <span className="branch-menu-label">{branch.label}</span>
                {branch.isActive ? (
                  <svg className="branch-menu-check" viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M5 10.5 8.5 14 15 7" />
                  </svg>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
