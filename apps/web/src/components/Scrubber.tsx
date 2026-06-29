import { useEffect, useRef, useState, type CSSProperties } from "react";

type ScrubberProps = {
  length: number;
  index: number;
  live: boolean;
  label: string;
  loading?: boolean;
  onScrub: (index: number) => void;
  onLive: () => void;
};

export function Scrubber({ length, index, live, label, loading, onScrub, onLive }: ScrubberProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragPos, setDragPos] = useState<number | null>(null);
  const [ripple, setRipple] = useState<{ key: number; x: number } | null>(null);
  const rippleKey = useRef(0);
  const dragging = useRef(false);
  const pendingIndex = useRef(index);

  useEffect(() => {
    if (!dragging.current) {
      pendingIndex.current = index;
    }
  }, [index]);

  const maxIndex = Math.max(length - 1, 0);
  const restPos = maxIndex === 0 ? 0 : index / maxIndex;
  const pos = dragPos ?? restPos;

  function ratioFromEvent(clientX: number) {
    const track = trackRef.current;
    if (!track) return 0;
    const rect = track.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(rect.width, 1)));
  }

  function indexFromRatio(ratio: number) {
    return Math.round(ratio * maxIndex);
  }

  function commit(ratio: number) {
    const next = indexFromRatio(ratio);
    if (next !== pendingIndex.current) {
      pendingIndex.current = next;
      onScrub(next);
    }
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (maxIndex === 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragging.current = true;
    const ratio = ratioFromEvent(event.clientX);
    setDragPos(ratio);
    setRipple({ key: rippleKey.current++, x: ratio });
    commit(ratio);
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragging.current) return;
    const ratio = ratioFromEvent(event.clientX);
    setDragPos(ratio);
    commit(ratio);
  }

  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragging.current) return;
    dragging.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const ratio = ratioFromEvent(event.clientX);
    const next = indexFromRatio(ratio);
    pendingIndex.current = next;
    onScrub(next);
    setDragPos(null);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      onScrub(Math.max(index - 1, 0));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      onScrub(Math.min(index + 1, maxIndex));
    } else if (event.key === "Home") {
      event.preventDefault();
      onScrub(0);
    } else if (event.key === "End") {
      event.preventDefault();
      onScrub(maxIndex);
    }
  }

  const ticks =
    length > 1
      ? Array.from({ length }, (_, i) => ({
          left: maxIndex === 0 ? 0 : (i / maxIndex) * 100,
          active: i <= index,
          current: i === index,
        }))
      : [];

  return (
    <div className={`scrubber${loading ? " is-loading" : ""}`}>
      <span className="scrubber-tx" title={label}>
        {label}
      </span>
      <div
        ref={trackRef}
        className={`scrub-track${dragPos !== null ? " is-dragging" : ""}`}
        style={{ "--pos": pos } as CSSProperties}
        role="slider"
        tabIndex={0}
        aria-label="Timeline scrubber"
        aria-valuemin={0}
        aria-valuemax={maxIndex}
        aria-valuenow={index}
        aria-valuetext={`${label}, ${live ? "live" : "history"}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={onKeyDown}
      >
        {ticks.map((tick, i) => (
          <span
            key={i}
            className={`scrub-tick${tick.active ? " is-active" : ""}${tick.current ? " is-current" : ""}`}
            style={{ left: `${tick.left}%` }}
            aria-hidden="true"
          />
        ))}
        <div className="scrub-fill" />
        <div className="scrub-thumb">
          {ripple ? (
            <span key={ripple.key} className="scrub-ripple" onAnimationEnd={() => setRipple(null)} />
          ) : null}
        </div>
      </div>
      <button type="button" className={`scrub-live${live ? " is-live" : ""}`} onClick={onLive}>
        Live
      </button>
    </div>
  );
}
