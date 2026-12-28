import { useEffect, useState } from "react";

interface PixelLoaderProps {
  label: string;
}

/** 4x4 pixel-grid matrix loader + shimmer label + tabular elapsed timer (transitions.dev + beautifului.dev). */
const DELAYS = [
  0, 90, 180, 270,
  90, 180, 270, 360,
  180, 270, 360, 450,
  270, 360, 450, 540,
];

export function PixelLoader({ label }: PixelLoaderProps) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const start = performance.now();
    const id = window.setInterval(() => {
      setElapsed((performance.now() - start) / 1000);
    }, 100);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="enter-up inline-flex items-center gap-3 rounded-2xl bg-[var(--bg-subtle)] px-3.5 py-2.5">
      <div className="grid grid-cols-4 gap-[2.5px]" aria-hidden="true">
        {DELAYS.map((d, i) => (
          <span
            key={i}
            className="pixel-dot h-[3px] w-[3px] rounded-full bg-[var(--accent-solid)]"
            style={{ animationDelay: `${d}ms` }}
          />
        ))}
      </div>
      <span className="shimmer-text text-[13px] font-medium">{label}</span>
      <span className="font-mono-num text-[11px] text-[var(--text-tertiary)]">
        {elapsed.toFixed(1)}s
      </span>
    </div>
  );
}
