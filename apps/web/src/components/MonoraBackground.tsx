import type { CSSProperties } from "react";

function channel(value: number) {
  return Math.round(Math.max(0, Math.min(1, value)) * 255);
}

function colorStop(color: [number, number, number], alpha: number) {
  return `rgba(${channel(color[0])}, ${channel(color[1])}, ${channel(color[2])}, ${alpha})`;
}

const palette = {
  base: [0.04, 0.04, 0.06] as [number, number, number],
  colors: [
    [0.24, 0.35, 0.72] as [number, number, number],
    [0.42, 0.22, 0.58] as [number, number, number],
    [0.18, 0.42, 0.55] as [number, number, number],
    [0.32, 0.28, 0.62] as [number, number, number],
  ],
};

export function MonoraBackground() {
  const alpha = [0.92, 0.78, 0.66, 0.52];
  return (
    <div
      className="monora-bg"
      aria-hidden="true"
      style={
        {
          "--monora-bg-base": colorStop(palette.base, 1),
          "--monora-bg-1": colorStop(palette.colors[0], alpha[0]),
          "--monora-bg-2": colorStop(palette.colors[1], alpha[1]),
          "--monora-bg-3": colorStop(palette.colors[2], alpha[2]),
          "--monora-bg-4": colorStop(palette.colors[3], alpha[3]),
        } as CSSProperties
      }
    />
  );
}
