import { useState } from "react";
import { CaretDown, Check, TerminalWindow } from "@phosphor-icons/react";

interface ToolEntry {
  name: string;
  args: Record<string, unknown>;
  result_preview: string;
  code_preview?: string;
  stdout_preview?: string;
  latency_ms?: number;
}

function describeTool(tool: ToolEntry): string {
  switch (tool.name) {
    case "search_vault_memory": {
      const q = String(tool.args?.query || "").trim();
      const shortQ = q.length > 44 ? `${q.slice(0, 44).replace(/\s+\S*$/, "")}…` : q;
      return `Searched Pinecone memory for “${shortQ}”`;
    }
    case "list_vault_documents":
      return "Reviewed your synced Box documents";
    case "run_python_analysis":
      return typeof tool.latency_ms === "number"
        ? `Ran Python on Sprite VM (${(tool.latency_ms / 1000).toFixed(1)}s)`
        : "Ran Python analysis on Sprite VM";
    case "create_pdf_document":
      return "Typeset formal PDF and saved to Box";
    case "sync_box_inbox":
      return "Synced new files from Box Vault";
    case "run_security_audit":
      return "Verified Sprite privacy & gateway locks";
    case "remember_personal_fact":
      return "Saved to personal memory (SQLite + Pinecone)";
    case "add_reminder":
      return "Saved reminder to personal memory";
    case "update_personal_memory":
      return "Updated personal memory";
    case "search_personal_memory":
      return "Searched personal memory in Pinecone";
    default:
      return tool.name.replace(/_/g, " ");
  }
}

export function ToolTrace({ tools }: { tools: ToolEntry[] }) {
  const [open, setOpen] = useState(false);
  if (!tools || tools.length === 0) return null;

  // Deduplicate identical consecutive descriptions while keeping rich Python inspection entries
  const entries = tools.filter((t, i, arr) => {
    if (i === 0) return true;
    if (t.code_preview) return true;
    return describeTool(t) !== describeTool(arr[i - 1]);
  });
  const hasInspectableDetail = entries.length > 1 || entries.some((t) => !!t.code_preview);
  const summaryLabel =
    entries.length === 1 ? describeTool(entries[0]) : `${entries.length} steps completed`;

  if (!hasInspectableDetail) {
    return (
      <div className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-tertiary)]">
        <Check size={11} weight="bold" className="shrink-0" />
        <span>{summaryLabel}</span>
      </div>
    );
  }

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
        <div className="enter-up mt-1.5 space-y-2 border-l-2 border-[var(--border-subtle)] py-0.5 pl-3">
          {entries.map((tool, idx) => (
            <div key={idx} className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                {tool.code_preview ? (
                  <TerminalWindow size={12} weight="bold" className="shrink-0 text-[var(--accent-solid)]" />
                ) : (
                  <Check size={12} weight="bold" className="shrink-0 text-[var(--text-tertiary)]" />
                )}
                <span>{describeTool(tool)}</span>
              </div>
              {tool.code_preview && (
                <div className="space-y-1.5 pl-5">
                  <pre className="font-mono-num max-h-48 overflow-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5 text-[11px] leading-relaxed text-[var(--text-primary)]">
                    <code>{tool.code_preview}</code>
                  </pre>
                  {tool.stdout_preview && (
                    <pre className="font-mono-num max-h-24 overflow-auto rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
                      <code>{tool.stdout_preview.trim()}</code>
                    </pre>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
