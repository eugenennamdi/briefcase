import { CheckCircle, WarningCircle } from "@phosphor-icons/react";
import { PixelLoader } from "./PixelLoader";
import type { TaskProgressStep } from "../types";

interface TaskProgressProps {
  steps: TaskProgressStep[];
  fallbackLabel: string;
}

/** Live multi-step execution progress (beautifului.dev Task Rows + transitions.dev morph). */
export function TaskProgress({ steps, fallbackLabel }: TaskProgressProps) {
  if (steps.length === 0) {
    return <PixelLoader label={fallbackLabel} />;
  }

  const running = steps.find((s) => s.status === "running");
  const finished = steps.filter((s) => s.status !== "running");

  return (
    <div
      className="enter-up max-w-[440px] space-y-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
      style={{ boxShadow: "var(--shadow-pill)" }}
    >
      {finished.map((step) => (
        <div key={step.id} className="flex items-center justify-between gap-3 text-xs">
          <div className="flex min-w-0 items-center gap-2 text-[var(--text-secondary)]">
            {step.status === "done" ? (
              <CheckCircle
                size={15}
                weight="fill"
                className="shrink-0 text-[var(--status-ok-text)]"
              />
            ) : (
              <WarningCircle
                size={15}
                weight="fill"
                className="shrink-0 text-[var(--status-danger-text)]"
              />
            )}
            <span className="truncate">{step.label}</span>
          </div>
          {typeof step.elapsed_ms === "number" && (
            <span className="font-mono-num shrink-0 text-[11px] text-[var(--text-tertiary)]">
              {(step.elapsed_ms / 1000).toFixed(1)}s
            </span>
          )}
        </div>
      ))}

      {running ? (
        <div className="pt-0.5">
          <PixelLoader label={`${running.label}…`} />
        </div>
      ) : (
        <div className="pt-0.5">
          <PixelLoader label={fallbackLabel} />
        </div>
      )}
    </div>
  );
}
