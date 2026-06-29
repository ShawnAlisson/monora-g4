import { useEffect, useState } from "react";

const MESSAGES = [
  "Preparing…",
  "Warming up…",
  "Almost there…",
  "Getting things ready…",
  "Spinning up…",
  "Hang tight…",
  "Loading magic…",
  "One moment…",
];

type PreparingMessageProps = {
  active: boolean;
};

export function PreparingMessage({ active }: PreparingMessageProps) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!active) {
      setIndex(0);
      return;
    }
    const id = window.setInterval(() => {
      setIndex((i) => (i + 1) % MESSAGES.length);
    }, 2400);
    return () => window.clearInterval(id);
  }, [active]);

  if (!active) return null;

  return (
    <div className="preview-loading">
      <p key={index} className="preparing-text">
        {MESSAGES[index]}
      </p>
    </div>
  );
}
