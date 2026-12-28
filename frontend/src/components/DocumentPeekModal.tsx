import { useEffect } from "react";
import { ChatCircleText, FilePdf, Warning, X } from "@phosphor-icons/react";
import type { VaultDocument } from "../types";

interface DocumentPeekModalProps {
  document: VaultDocument | null;
  onClose: () => void;
  onAskAboutFile: (doc: VaultDocument) => void;
}

/** Apple Quick-Look sheet for inspecting any cited Box document in 1 click. */
export function DocumentPeekModal({
  document: doc,
  onClose,
  onAskAboutFile,
}: DocumentPeekModalProps) {
  useEffect(() => {
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doc, onClose]);

  if (!doc) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-backdrop)] p-4 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="enter-up flex max-h-[84vh] w-full max-w-[600px] flex-col overflow-hidden rounded-[22px] bg-[var(--bg-surface)]"
        style={{ boxShadow: "var(--shadow-drawer)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-solid)]">
              <FilePdf size={19} weight="duotone" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                {doc.name}
              </h3>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                <span className="capitalize">{doc.category}</span>
                {typeof doc.metadata?.amount_usd === "number" && (
                  <>
                    <span>·</span>
                    <span className="font-mono-num font-medium text-[var(--text-primary)]">
                      $
                      {doc.metadata.amount_usd.toLocaleString("en-US", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </>
                )}
                {doc.pinecone_indexed && (
                  <>
                    <span>·</span>
                    <span className="text-[var(--status-ok-text)]">Searchable in Pinecone</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close document preview"
            className="pressable hover-surface rounded-full p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <X size={16} weight="bold" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <p className="text-[13.5px] leading-relaxed text-[var(--text-secondary)]">{doc.summary}</p>

          {doc.metadata?.key_warning && (
            <div className="flex items-start gap-2 rounded-xl border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2.5 text-xs text-[var(--status-warn-text)]">
              <Warning size={15} weight="fill" className="mt-0.5 shrink-0" />
              <span>{doc.metadata.key_warning}</span>
            </div>
          )}

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4">
            <p className="mb-2 text-[11px] font-medium text-[var(--text-tertiary)]">
              Extracted text
            </p>
            <pre className="font-mono-num whitespace-pre-wrap text-[12px] leading-relaxed text-[var(--text-primary)]">
              {(doc.extracted_text || "No text extracted.").replace(/\n[ \t]+(?=[a-z(])/g, " ")}
            </pre>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="pressable hover-surface rounded-full border border-[var(--border-strong)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)]"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onAskAboutFile(doc);
            }}
            className="pressable inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-solid)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            <ChatCircleText size={14} weight="fill" />
            Ask about this file
          </button>
        </div>
      </div>
    </div>
  );
}
