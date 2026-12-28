import { useState } from "react";
import { CaretDown, CheckCircle } from "@phosphor-icons/react";

interface ToolEntry {
  name: string;
  args: Record<string, unknown>;
  result_preview: string;
}

function describeTool(tool: ToolEntry): string {
  switch (tool.name) {
    case "search_vault_memory":
      return `Searched your files for “${String(tool.args?.query || "").slice(0, 40)}”`;
    case "list_vault_documents":
      return "Reviewed your synced Box documents";
    case "run_python_analysis":
      return "Ran calculations and generated visuals";
    case "create_pdf_document":
      return "Typeset formal PDF and saved to Box";
    case "sync_box_inbox":
      return "Synced new files from Box";
    case "run_security_audit":
      return "Checked workspace privacy & locks";
    default:
      return tool.name.replace(/_/g, " ");
  }
}

export function ToolTrace({ tools }: { tools: ToolEntry[] }) {
  const [open, setOpen] = useState(false);
  if (!tools || tools.length === 0) return null;

  // Deduplicate identical consecutive descriptions (e.g. a retry)
  const steps = tools.map(describeTool).filter((v, i, arr) => i === 0 || arr[i - 1] !== v);

  return (
    <div className="mb-2.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="pressable inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
      >
        <span>
          {steps.length} {steps.length === 1 ? "step" : "steps"} completed
        </span>
        <CaretDown
          size={12}
          weight="bold"
          className="transition-transform duration-200"
          style={{ transform: open ? "rotate(180deg)" : "rotate(0deg)" }}
        />
      </button>

      {open && (
        <div className="enter-up mt-2 space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2.5">
          {steps.map((label, idx) => (
            <div key={idx} className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <CheckCircle size={14} weight="fill" className="shrink-0 text-[var(--status-ok-text)]" />
              <span>{label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
