import { useState } from "react";
import { CaretDown, Check } from "@phosphor-icons/react";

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
    case "remember_personal_fact":
      return "Saved to personal memory";
    case "add_reminder":
      return "Saved reminder";
    case "update_personal_memory":
      return "Updated personal memory";
    case "search_personal_memory":
      return "Checked personal memory";
    default:
      return tool.name.replace(/_/g, " ");
  }
}

export function ToolTrace({ tools }: { tools: ToolEntry[] }) {
  const [open, setOpen] = useState(false);
  if (!tools || tools.length === 0) return null;

  // Deduplicate identical consecutive descriptions (e.g. a retry)
  const steps = tools.map(describeTool).filter((v, i, arr) => i === 0 || arr[i - 1] !== v);
  const summaryLabel = steps.length === 1 ? steps[0] : `${steps.length} steps completed`;

  return (
    <div className="mb-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="pressable inline-flex items-center gap-1 rounded-md py-0.5 text-[12px] font-medium text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
      >
        <span>{summaryLabel}</span>
        <CaretDown
          size={11}
          weight="bold"
          className="transition-transform duration-200"
          style={{ transform: open ? "rotate(180deg)" : "rotate(0deg)" }}
        />
      </button>

      {open && (
        <div className="enter-up mt-1.5 space-y-1.5 border-l-2 border-[var(--border-subtle)] pl-3 py-0.5">
          {steps.map((label, idx) => (
            <div key={idx} className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <Check size={12} weight="bold" className="shrink-0 text-[var(--text-tertiary)]" />
              <span>{label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
