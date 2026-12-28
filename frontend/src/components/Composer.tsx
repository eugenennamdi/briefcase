import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  At,
  FilePdf,
  FolderSimple,
  Headphones,
  Microphone,
  Paperclip,
  Plus,
  ArrowsClockwise,
  ShieldWarning,
  Sparkle,
  SpeakerHigh,
  Stop,
  X,
} from "@phosphor-icons/react";
import type { VaultDocument } from "../types";

interface ComposerProps {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  busy: boolean;
  recording: boolean;
  recordingSec: number;
  onToggleRecording: () => void;
  onCancelRecording: () => void;
  speakReplies: boolean;
  onToggleSpeak: () => void;
  hasDeepgram: boolean;
  hasBox: boolean;
  documents: VaultDocument[];
  onUploadFile: (file: File) => void;
  onSyncBox: () => void;
  onGenerateBriefing: () => void;
  onSeedSample: () => void;
  onTestSafety: () => void;
}

export function Composer({
  value,
  onChange,
  onSend,
  busy,
  recording,
  recordingSec,
  onToggleRecording,
  onCancelRecording,
  speakReplies,
  onToggleSpeak,
  hasDeepgram,
  hasBox,
  documents,
  onUploadFile,
  onSyncBox,
  onGenerateBriefing,
  onSeedSample,
  onTestSafety,
}: ComposerProps) {
  const [focused, setFocused] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const verifiedDocs = documents.filter((d) => d.trust_status === "verified");

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setPlusOpen(false);
        setFilesOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPlusOpen(false);
        setFilesOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const next = Math.min(el.scrollHeight, 150);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > 150 ? "auto" : "hidden";
  }, [value]);

  const insertFileMention = (name: string) => {
    const next = value ? `${value.trimEnd()} @${name} ` : `Summarize @${name} `;
    onChange(next);
    setFilesOpen(false);
    textareaRef.current?.focus();
  };

  const canSend = value.trim().length > 0 && !busy && !recording;

  return (
    <div ref={wrapRef} className="relative w-full">
      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            onUploadFile(f);
            e.target.value = "";
          }
        }}
      />

      {/* + Action Popover (anchored to bottom-left trigger, exit-only crispness) */}
      {plusOpen && (
        <div
          className="absolute bottom-[calc(100%+10px)] left-0 z-30 w-64 origin-bottom-left rounded-2xl bg-[var(--bg-surface)] p-1.5"
          style={{ boxShadow: "var(--shadow-popover)" }}
        >
          <button
            type="button"
            disabled={!hasBox || busy}
            onClick={() => {
              setPlusOpen(false);
              fileInputRef.current?.click();
            }}
            className="pressable hover-surface flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-[var(--text-primary)] disabled:opacity-40"
          >
            <Paperclip size={16} weight="bold" className="text-[var(--text-secondary)]" />
            Upload file to Box
          </button>

          <button
            type="button"
            disabled={!hasBox || busy}
            onClick={() => {
              setPlusOpen(false);
              onSyncBox();
            }}
            className="pressable hover-surface flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-[var(--text-primary)] disabled:opacity-40"
          >
            <ArrowsClockwise size={16} weight="bold" className="text-[var(--text-secondary)]" />
            Sync Box inbox
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setPlusOpen(false);
              onGenerateBriefing();
            }}
            className="pressable hover-surface flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-[var(--text-primary)] disabled:opacity-40"
          >
            <Headphones size={16} weight="bold" className="text-[var(--text-secondary)]" />
            Record morning briefing
          </button>

          <div className="my-1 border-t border-[var(--border-subtle)]" />

          <button
            type="button"
            disabled={!hasBox || busy}
            onClick={() => {
              setPlusOpen(false);
              onSeedSample();
            }}
            className="pressable hover-surface flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <Sparkle size={16} weight="bold" className="text-[var(--accent-solid)]" />
            Try sample Q4 receipts & lease
          </button>

          <button
            type="button"
            disabled={!hasBox || busy}
            onClick={() => {
              setPlusOpen(false);
              onTestSafety();
            }}
            className="pressable hover-surface flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] text-[var(--status-danger-text)] disabled:opacity-40"
          >
            <ShieldWarning size={16} weight="bold" />
            Test safety with a fake attack PDF
          </button>
        </div>
      )}

      {/* @ Files Picker Popover (Beautiful UI Prompt Bar pattern) */}
      {filesOpen && (
        <div
          className="absolute bottom-[calc(100%+10px)] left-11 z-30 max-h-64 w-72 origin-bottom-left overflow-y-auto rounded-2xl bg-[var(--bg-surface)] p-1.5"
          style={{ boxShadow: "var(--shadow-popover)" }}
        >
          <p className="px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-tertiary)]">
            Reference a Box file
          </p>
          {verifiedDocs.length === 0 ? (
            <p className="px-2.5 py-2 text-xs text-[var(--text-secondary)]">
              No files synced yet. Click + to upload or try sample files.
            </p>
          ) : (
            verifiedDocs.map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => insertFileMention(doc.name)}
                className="pressable hover-surface flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left"
              >
                <FilePdf size={15} weight="duotone" className="shrink-0 text-[var(--accent-solid)]" />
                <span className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                  {doc.name}
                </span>
              </button>
            ))
          )}
        </div>
      )}

      {/* Concentric Composer Shell (outer 24px, padding 12px, inner 12px/full) */}
      <div
        className="rounded-[24px] bg-[var(--bg-surface)] p-3 transition-shadow duration-200"
        style={{
          boxShadow: focused ? "var(--shadow-composer-focus)" : "var(--shadow-composer)",
        }}
      >
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          disabled={recording || busy}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (canSend) onSend();
            }
          }}
          placeholder={
            recording
              ? `Listening (${recordingSec}s)… click stop to send`
              : "Ask about your files, or tap the mic…"
          }
          className="max-h-36 w-full resize-none overflow-hidden bg-transparent px-1.5 py-0.5 text-[15px] leading-relaxed text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none disabled:opacity-60"
        />

        <div className="mt-1.5 flex items-center justify-between gap-2">
          {/* Left inline controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="More actions"
              onClick={() => {
                setFilesOpen(false);
                setPlusOpen((v) => !v);
              }}
              className="pressable flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover-surface"
            >
              <Plus size={15} weight="bold" />
            </button>

            <button
              type="button"
              onClick={() => {
                setPlusOpen(false);
                setFilesOpen((v) => !v);
              }}
              className="pressable inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <At size={13} weight="bold" />
              <span>Files</span>
              {verifiedDocs.length > 0 && (
                <span className="font-mono-num text-[11px] text-[var(--text-tertiary)]">
                  {verifiedDocs.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleSpeak}
              aria-pressed={speakReplies}
              aria-label="Toggle voice replies"
              className={`pressable inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium ${
                speakReplies
                  ? "border-[var(--accent-solid)]/25 bg-[var(--accent-soft)] text-[var(--accent-text)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
              }`}
            >
              <SpeakerHigh size={13} weight={speakReplies ? "fill" : "regular"} />
              <span>Voice</span>
            </button>
          </div>

          {/* Right voice + send controls */}
          <div className="flex items-center gap-2">
            {recording && (
              <>
                <span className="font-mono-num text-xs font-medium text-[var(--status-danger-text)]">
                  0:{recordingSec.toString().padStart(2, "0")}
                </span>
                <button
                  type="button"
                  onClick={onCancelRecording}
                  aria-label="Cancel voice recording"
                  title="Discard recording"
                  className="pressable hover-surface flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <X size={13} weight="bold" />
                </button>
              </>
            )}

            <div className="relative">
              {recording && (
                <span className="mic-ring pointer-events-none absolute inset-0 rounded-full bg-[var(--status-danger-text)]" />
              )}
              <button
                type="button"
                disabled={!hasDeepgram || (busy && !recording)}
                onClick={onToggleRecording}
                aria-label={recording ? "Stop recording" : "Speak to Briefcase"}
                className={`pressable relative flex h-8 w-8 items-center justify-center rounded-full border ${
                  recording
                    ? "border-transparent bg-[#DC2626] text-white"
                    : "border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover-surface"
                } disabled:cursor-not-allowed disabled:opacity-40`}
              >
                {recording ? <Stop size={13} weight="fill" /> : <Microphone size={15} weight="bold" />}
              </button>
            </div>

            <button
              type="button"
              disabled={!canSend}
              onClick={onSend}
              aria-label="Send message"
              className="pressable flex h-8 w-8 items-center justify-center rounded-full text-white disabled:cursor-not-allowed"
              style={{
                backgroundColor: canSend ? "var(--accent-solid)" : "var(--accent-disabled)",
              }}
            >
              <ArrowUp size={15} weight="bold" />
            </button>
          </div>
        </div>
      </div>

      {/* Discreet Box badge footer below composer */}
      <div className="mt-2 flex items-center justify-center gap-1.5 px-2 text-center text-[11px] text-[var(--text-tertiary)]">
        <FolderSimple size={12} weight="bold" className="shrink-0" />
        <span>Private Box workspace · No passwords stored</span>
      </div>
    </div>
  );
}
