import { useMemo, useState } from "react";
import { ArrowSquareOut, ChatCircleText, Warning, X } from "@phosphor-icons/react";
import { AudioBar } from "./AudioBar";
import { FileTypeIcon, formatCategory, isAudioFile, isImageFile } from "./FileTypeIcon";
import { MarkdownText } from "./MarkdownText";
import type { VaultDocument } from "../types";

interface DocumentPeekModalProps {
  document: VaultDocument | null;
  onClose: () => void;
  onAskAboutFile: (doc: VaultDocument) => void;
}

type DocBlock =
  | { kind: "title"; text: string }
  | { kind: "meta"; items: Array<{ label: string; value: string }> }
  | { kind: "clause"; num: string; heading?: string; body: string }
  | { kind: "line_items"; items: Array<{ label: string; amount: string; isTotal?: boolean }> }
  | { kind: "note"; label: string; body: string }
  | { kind: "bullet"; text: string }
  | { kind: "paragraph"; text: string };

const ACRONYMS = new Set([
  "AI",
  "ID",
  "LLC",
  "PDF",
  "Q1",
  "Q2",
  "Q3",
  "Q4",
  "SF",
  "SFO",
  "JFK",
  "US",
  "USA",
  "UTC",
  "USD",
  "4B",
]);

function formatHeadingCase(text: string): string {
  const cleaned = text.replace(/\s+[—–-]\s+/g, " · ").trim();
  const letters = cleaned.replace(/[^A-Za-z]/g, "");
  const isAllCaps = letters.length > 3 && letters === letters.toUpperCase();
  if (!isAllCaps) return cleaned;

  return cleaned
    .split(/(\s+)/)
    .map((tok) => {
      if (!tok.trim() || tok === "·" || tok === "&") return tok;
      if (tok.toLowerCase() === "fly.io") return "Fly.io";
      const core = tok.replace(/^[(["']+|[,.;:)\]"']+$/g, "");
      if (ACRONYMS.has(core.toUpperCase()) || /^\d+[A-Za-z]$/.test(core)) {
        return tok.toUpperCase();
      }
      return tok.replace(/[A-Za-z]+/g, (w) => {
        if (ACRONYMS.has(w.toUpperCase())) return w.toUpperCase();
        return w[0].toUpperCase() + w.slice(1).toLowerCase();
      });
    })
    .join("")
    .replace(/\s{2,}/g, " ");
}

function dedentAndUnwrap(raw: string): string {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const indents = lines
    .filter((l) => l.trim().length > 0)
    .map((l) => l.length - l.trimStart().length);
  const minIndent = indents.length ? Math.min(...indents) : 0;
  const dedented = lines.map((l) => (l.length >= minIndent ? l.slice(minIndent) : l));

  const merged: string[] = [];
  for (const line of dedented) {
    const trimmed = line.trim();
    if (!trimmed) {
      merged.push("");
      continue;
    }
    const extraIndent = line.length - line.trimStart().length;
    const isList = /^(?:\d+\.\s|[-*•]\s)/.test(trimmed);
    // Only unwrap lines indented noticeably deeper than the base margin (wrapped clause continuations)
    if (extraIndent >= 2 && !isList && merged.length > 0 && merged[merged.length - 1] !== "") {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${trimmed}`;
    } else {
      merged.push(trimmed);
    }
  }
  return merged.join("\n").replace(/->/g, "→").trim();
}

function parseDocumentText(raw: string): DocBlock[] {
  const normalized = dedentAndUnwrap(raw);
  if (!normalized) return [];

  const rawLines = normalized
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^[-=_*~·—–\s]{3,}$/.test(l));

  const blocks: DocBlock[] = [];
  let pendingMeta: Array<{ label: string; value: string }> = [];
  let pendingItems: Array<{ label: string; amount: string; isTotal?: boolean }> = [];

  const flushMeta = () => {
    if (pendingMeta.length > 0) {
      blocks.push({ kind: "meta", items: pendingMeta });
      pendingMeta = [];
    }
  };

  const flushItems = () => {
    if (pendingItems.length > 0) {
      blocks.push({ kind: "line_items", items: pendingItems });
      pendingItems = [];
    }
  };

  rawLines.forEach((line, idx) => {
    // 1. Document title (first short non-key-value line in multi-line structured docs)
    if (
      idx === 0 &&
      rawLines.length > 1 &&
      line.length <= 84 &&
      !line.includes(":") &&
      !line.includes("|") &&
      !/^\d+\./.test(line)
    ) {
      blocks.push({ kind: "title", text: formatHeadingCase(line) });
      return;
    }

    // 2. Pipe-delimited metadata row (e.g., "Effective Date: ... | Landlord: ...")
    if (line.includes("|") && line.includes(":")) {
      flushItems();
      const parts = line
        .split("|")
        .map((p) => p.trim())
        .filter(Boolean);
      const parsed = parts
        .map((p) => {
          const m = p.match(/^([^:]{2,36}):\s*(.+)$/);
          return m ? { label: m[1].trim(), value: m[2].trim() } : null;
        })
        .filter((x): x is { label: string; value: string } => x !== null);
      if (parsed.length === parts.length && parsed.length > 0) {
        pendingMeta.push(...parsed);
        return;
      }
    }

    // 3. Monetary line item or total (handles colon or space-delimited, markdown **, discounts)
    const strippedMoneyLine = line.replace(/^[-*•]\s+/, "").replace(/\*\*/g, "").trim();
    const moneyMatch =
      strippedMoneyLine.match(/^([^:]{2,56}):\s*(-?[$€£][\d,]+(?:\.\d{2})?)$/) ||
      (!/^\d+\.\s/.test(strippedMoneyLine) &&
      !strippedMoneyLine.includes(":") &&
      !/[!?]\s/.test(strippedMoneyLine)
        ? strippedMoneyLine.match(/^([^!?\n]{2,52}?)\s+(-?[$€£][\d,]+(?:\.\d{2})?)$/)
        : null);
    if (moneyMatch) {
      flushMeta();
      const rawLabel = moneyMatch[1].trim();
      const isTotal = /^(total|amount due|balance|grand total)\b/i.test(rawLabel);
      pendingItems.push({
        label: isTotal ? formatHeadingCase(rawLabel) : rawLabel,
        amount: moneyMatch[2].trim(),
        isTotal,
      });
      return;
    }

    // 4. Numbered clause (e.g., "1. Monthly Rent: Current rent...")
    const clauseMatch = line.match(/^(\d+)\.\s+(.+)$/);
    if (clauseMatch) {
      flushMeta();
      flushItems();
      const rest = clauseMatch[2].trim();
      const headMatch = rest.match(/^([^:]{2,64}):\s*(.+)$/);
      if (headMatch) {
        blocks.push({
          kind: "clause",
          num: clauseMatch[1],
          heading: formatHeadingCase(headMatch[1].trim()),
          body: headMatch[2].trim(),
        });
      } else {
        blocks.push({ kind: "clause", num: clauseMatch[1], body: rest });
      }
      return;
    }

    // 5. Notes footer
    const noteMatch = line.match(/^(Notes?):\s*(.+)$/i);
    if (noteMatch) {
      flushMeta();
      flushItems();
      blocks.push({ kind: "note", label: "Notes", body: noteMatch[2].trim() });
      return;
    }

    // 6. Single metadata key:value line (Category, Property, Confirmation, Payment, etc.)
    const kvMatch = line.match(
      /^(Category|Route|Tracking|Status|Date|Due Date|Receipt ID|Receipt #|Invoice #|Folio #|Confirmation|Property|Address|Merchant|Vendor|Payment|Payment Method|Landlord|Effective Date|Client|Contact):\s*(.+)$/i
    );
    if (kvMatch) {
      flushItems();
      pendingMeta.push({ label: kvMatch[1].trim(), value: kvMatch[2].trim() });
      return;
    }

    // 7. Bullet item
    if (/^[-*•]\s+/.test(line)) {
      flushMeta();
      flushItems();
      blocks.push({ kind: "bullet", text: line.replace(/^[-*•]\s+/, "") });
      return;
    }

    // 8. Standard prose paragraph
    flushMeta();
    flushItems();
    blocks.push({ kind: "paragraph", text: line });
  });

  flushMeta();
  flushItems();
  return blocks;
}

/** Apple Quick-Look sheet for inspecting any cited Box document in 1 click. */
export function DocumentPeekModal({
  document: doc,
  onClose,
  onAskAboutFile,
}: DocumentPeekModalProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const lowerName = (doc?.name || "").toLowerCase();
  const isRawCode = lowerName.endsWith(".json") || lowerName.endsWith(".csv");
  const isMarkdown = lowerName.endsWith(".md");
  const canRenderInlineImg = isImageFile(lowerName) && !lowerName.endsWith(".heic") && !imgFailed;

  const blocks = useMemo(
    () => (doc?.extracted_text && !isRawCode && !isMarkdown ? parseDocumentText(doc.extracted_text) : []),
    [doc?.extracted_text, isRawCode, isMarkdown]
  );

  if (!doc) return null;

  const sttConf =
    typeof doc.metadata?.stt_confidence === "number" && doc.metadata.stt_confidence > 0
      ? `${Math.round(doc.metadata.stt_confidence * 100)}% confidence`
      : "";
  const audioDur =
    typeof doc.metadata?.audio_duration_sec === "number" && doc.metadata.audio_duration_sec > 0
      ? `${Math.round(doc.metadata.audio_duration_sec)}s`
      : "";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={doc.name}
      className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--bg-backdrop)] p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="enter-up flex max-h-[90dvh] w-full max-w-[620px] flex-col overflow-hidden rounded-t-[22px] rounded-b-none bg-[var(--bg-surface)] sm:max-h-[85vh] sm:rounded-[22px]"
        style={{ boxShadow: "var(--shadow-drawer)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-solid)]">
              <FileTypeIcon filename={doc.name} size={19} />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                {doc.name}
              </h3>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <span className="capitalize">{formatCategory(doc.category)}</span>
                {typeof doc.metadata?.amount_usd === "number" && (
                  <>
                    <span className="text-[var(--text-tertiary)]">·</span>
                    <span className="font-mono-num font-medium text-[var(--text-primary)]">
                      $
                      {doc.metadata.amount_usd.toLocaleString("en-US", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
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

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          <p className="text-pretty text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
            {doc.summary}
          </p>

          {doc.metadata?.key_warning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[var(--status-warn-text)]">
              <Warning size={15} weight="fill" className="mt-0.5 shrink-0" />
              <span>{doc.metadata.key_warning}</span>
            </div>
          )}

          {/* Inline original photo preview for receipt/screenshot images */}
          {canRenderInlineImg && (
            <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
              <img
                src={`/api/documents/${doc.id}/file?v=${Math.floor(doc.updated_at || 0)}`}
                alt={doc.name}
                onError={() => setImgFailed(true)}
                className="framed-media mx-auto max-h-72 w-auto rounded-xl object-contain"
              />
            </div>
          )}

          {/* Inline audio player for voice memos dropped into Box */}
          {isAudioFile(doc.name) && (
            <div className="space-y-1.5">
              <AudioBar src={`/api/documents/${doc.id}/file`} label="Voice memo" />
              <p className="px-1 text-[11px] text-[var(--text-tertiary)]">
                Transcribed by Deepgram Nova-3
                {sttConf ? ` · ${sttConf}` : ""}
                {audioDur ? ` · ${audioDur}` : ""}
              </p>
            </div>
          )}

          {/* Formatted Document Sheet */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 sm:p-5">
            {isRawCode ? (
              <pre className="font-mono-num overflow-x-auto whitespace-pre-wrap text-[12.5px] leading-relaxed text-[var(--text-primary)]">
                {doc.extracted_text}
              </pre>
            ) : isMarkdown ? (
              <MarkdownText content={doc.extracted_text} />
            ) : blocks.length === 0 ? (
              <p className="text-[13px] text-[var(--text-tertiary)]">
                No readable text found in this document.
              </p>
            ) : (
              <div className="space-y-4">
                {blocks.map((block, i) => {
                  if (block.kind === "title") {
                    return (
                      <h4
                        key={i}
                        className="border-b border-[var(--border-subtle)] pb-3 text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]"
                      >
                        {block.text}
                      </h4>
                    );
                  }

                  if (block.kind === "meta") {
                    return (
                      <dl
                        key={i}
                        className="grid grid-cols-1 gap-x-6 gap-y-2.5 border-b border-[var(--border-subtle)] pb-4 sm:grid-cols-2"
                      >
                        {block.items.map((item, j) => (
                          <div key={j} className="min-w-0">
                            <dt className="text-[11px] font-medium text-[var(--text-tertiary)]">
                              {item.label}
                            </dt>
                            <dd className="mt-0.5 text-[13px] font-medium text-[var(--text-primary)]">
                              {item.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    );
                  }

                  if (block.kind === "clause") {
                    return (
                      <div key={i} className="flex items-start gap-3">
                        <span className="font-mono-num mt-[2px] w-4 shrink-0 text-[12px] font-medium text-[var(--text-tertiary)]">
                          {block.num}.
                        </span>
                        <div className="min-w-0 flex-1">
                          {block.heading && (
                            <p className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                              {block.heading}
                            </p>
                          )}
                          <p
                            className={`text-pretty text-[13.5px] leading-[1.6] text-[var(--text-secondary)] ${
                              block.heading ? "mt-0.5" : ""
                            }`}
                          >
                            {block.body}
                          </p>
                        </div>
                      </div>
                    );
                  }

                  if (block.kind === "line_items") {
                    return (
                      <div key={i}>
                        {block.items.map((item, j) => (
                          <div
                            key={j}
                            className={`flex items-baseline justify-between gap-4 ${
                              item.isTotal
                                ? "mt-1 border-t border-[var(--border-strong)] pt-3 text-[13.5px] font-semibold text-[var(--text-primary)]"
                                : `py-2 text-[13px] text-[var(--text-secondary)] ${
                                    j === 0 ? "pt-0" : "border-t border-[var(--border-subtle)]"
                                  }`
                            }`}
                          >
                            <span>{item.label}</span>
                            <span
                              className={`font-mono-num shrink-0 ${
                                item.isTotal
                                  ? "text-[14px] font-semibold text-[var(--text-primary)]"
                                  : "font-medium text-[var(--text-primary)]"
                              }`}
                            >
                              {item.amount}
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  }

                  if (block.kind === "note") {
                    return (
                      <div
                        key={i}
                        className="border-t border-[var(--border-subtle)] pt-3 text-[12.5px] leading-relaxed text-[var(--text-secondary)]"
                      >
                        <span className="font-medium text-[var(--text-primary)]">
                          {block.label}:{" "}
                        </span>
                        {block.body}
                      </div>
                    );
                  }

                  if (block.kind === "bullet") {
                    return (
                      <div key={i} className="flex items-start gap-2.5 text-[13.5px] leading-[1.6] text-[var(--text-secondary)]">
                        <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-tertiary)]" />
                        <span className="text-pretty">{block.text}</span>
                      </div>
                    );
                  }

                  return (
                    <p
                      key={i}
                      className="text-pretty text-[13.5px] leading-[1.6] text-[var(--text-secondary)]"
                    >
                      {block.text}
                    </p>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="safe-pb flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-4 pt-3 sm:px-5 sm:py-3">
          <div className="flex items-center gap-3.5">
            <a
              href={`/api/documents/${doc.id}/file`}
              target="_blank"
              rel="noreferrer"
              className="pressable inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Open original
              <ArrowSquareOut size={13} weight="bold" />
            </a>
            {doc.box_file_id && (
              <a
                href={`https://app.box.com/file/${encodeURIComponent(doc.box_file_id)}`}
                target="_blank"
                rel="noreferrer"
                className="pressable hidden items-center gap-1 text-xs font-medium text-[var(--text-tertiary)] hover:text-[var(--text-primary)] sm:inline-flex"
              >
                Open in Box
                <ArrowSquareOut size={12} weight="bold" />
              </a>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="pressable hover-surface h-9 rounded-full border border-[var(--border-strong)] px-4 text-xs font-medium text-[var(--text-primary)] sm:h-auto sm:px-3.5 sm:py-1.5"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onAskAboutFile(doc);
              }}
              className="pressable inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent-solid)] px-4 text-xs font-medium text-white hover:bg-[var(--accent-hover)] sm:h-auto sm:px-3.5 sm:py-1.5"
            >
              <ChatCircleText size={14} weight="fill" />
              Ask about this file
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
