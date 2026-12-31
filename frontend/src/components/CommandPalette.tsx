import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowsClockwise,
  Brain,
  Camera,
  ChartBar,
  ChatCircleText,
  FilePdf,
  FileText,
  FolderSimple,
  Headphones,
  LockSimple,
  MagnifyingGlass,
  Moon,
  ShieldWarning,
  Sun,
  UploadSimple,
} from "@phosphor-icons/react";
import { formatCategory } from "./FileTypeIcon";
import type { ChatThread, VaultDocument } from "../types";

export interface PaletteItem {
  id: string;
  group: "Actions" | "Past conversations" | "Your Box files" | "Workspace & safety";
  label: string;
  hint?: string;
  icon:
    | "chart"
    | "pdf"
    | "file"
    | "briefing"
    | "upload"
    | "sync"
    | "safety"
    | "attack"
    | "snapshot"
    | "theme"
    | "files"
    | "memory"
    | "chat";
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  documents: VaultDocument[];
  threads: ChatThread[];
  darkMode: boolean;
  busy?: boolean;
  hasBox?: boolean;
  onRunPrompt: (prompt: string) => void;
  onPeekDocument: (doc: VaultDocument) => void;
  onSelectThread: (threadId: string) => void;
  onUploadTrigger: () => void;
  onSyncBox: () => void;
  onGenerateBriefing: () => void;
  onOpenDrawer: (tab: "files" | "memory" | "briefings" | "safety") => void;
  onRunProbe: () => void;
  onTestSafety: () => void;
  onSaveSnapshot: () => void;
  onToggleTheme: () => void;
}

/** Keyboard-first Spotlight palette — opens instantly with zero animation (emil-design-eng). */
export function CommandPalette({
  open,
  onClose,
  documents,
  threads,
  darkMode,
  busy = false,
  hasBox = true,
  onRunPrompt,
  onPeekDocument,
  onSelectThread,
  onUploadTrigger,
  onSyncBox,
  onGenerateBriefing,
  onOpenDrawer,
  onRunProbe,
  onTestSafety,
  onSaveSnapshot,
  onToggleTheme,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const items = useMemo<PaletteItem[]>(() => {
    const base: PaletteItem[] = [
      {
        id: "opt-out-pdf",
        group: "Actions",
        label: "Draft lease opt-out letter PDF",
        hint: "Saves to Box",
        icon: "pdf",
        run: () =>
          onRunPrompt(
            "Draft a formal opt-out letter PDF for my Unit 4B lease before the January 31, 2027 deadline and save it to Box."
          ),
      },
      {
        id: "q4-chart",
        group: "Actions",
        label: "Total Q4 spending & build chart + CSV",
        hint: "Chart & CSV",
        icon: "chart",
        run: () =>
          onRunPrompt(
            "Total my Q4 receipts, build a clean editorial white/cobalt spending bar chart PNG and CSV spreadsheet, and save both to Box."
          ),
      },
      {
        id: "morning-brief",
        group: "Actions",
        label: "Record today’s morning audio briefing",
        hint: "Audio summary",
        icon: "briefing",
        run: onGenerateBriefing,
      },
      {
        id: "upload-file",
        group: "Actions",
        label: "Upload a PDF, receipt, or voice note to Box",
        hint: "Box Vault",
        icon: "upload",
        run: () => {
          if (!busy && hasBox) onUploadTrigger();
        },
      },
      {
        id: "sync-box",
        group: "Actions",
        label: "Sync Box Vault now",
        icon: "sync",
        run: () => {
          if (!busy && hasBox) onSyncBox();
        },
      },
      ...threads.slice(0, 5).map<PaletteItem>((th) => ({
        id: `thread-${th.id}`,
        group: "Past conversations",
        label: th.title,
        hint: `${th.message_count} msgs`,
        icon: "chat",
        run: () => onSelectThread(th.id),
      })),
      ...documents
        .filter((d) => d.trust_status === "verified")
        .map<PaletteItem>((d) => ({
          id: `doc-${d.id}`,
          group: "Your Box files",
          label: d.name,
          hint: formatCategory(d.category),
          icon: "file",
          run: () => onPeekDocument(d),
        })),
      {
        id: "open-memory",
        group: "Workspace & safety",
        label: "Open Memory, reminders & history",
        icon: "memory",
        run: () => onOpenDrawer("memory"),
      },
      {
        id: "open-files",
        group: "Workspace & safety",
        label: "Open Files drawer",
        icon: "files",
        run: () => onOpenDrawer("files"),
      },
      {
        id: "run-probe",
        group: "Workspace & safety",
        label: "Run live privacy & isolation check",
        hint: "0 secrets · Air-gap · 403",
        icon: "safety",
        run: () => {
          onOpenDrawer("safety");
          onRunProbe();
        },
      },
      {
        id: "test-safety",
        group: "Workspace & safety",
        label: "Run security test",
        hint: "Simulated attack PDF",
        icon: "attack",
        run: onTestSafety,
      },
      {
        id: "save-snapshot",
        group: "Workspace & safety",
        label: "Save safety snapshot (~300ms undo)",
        icon: "snapshot",
        run: () => {
          onOpenDrawer("safety");
          onSaveSnapshot();
        },
      },
      {
        id: "toggle-theme",
        group: "Workspace & safety",
        label: darkMode ? "Switch to light mode" : "Switch to dark mode",
        icon: "theme",
        run: onToggleTheme,
      },
    ];
    return base;
  }, [
    documents,
    threads,
    darkMode,
    onRunPrompt,
    onPeekDocument,
    onSelectThread,
    onUploadTrigger,
    onSyncBox,
    onGenerateBriefing,
    onOpenDrawer,
    onRunProbe,
    onTestSafety,
    onSaveSnapshot,
    onToggleTheme,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        (i.hint || "").toLowerCase().includes(q) ||
        i.group.toLowerCase().includes(q)
    );
  }, [items, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    setActiveIdx((idx) => (filtered.length === 0 ? 0 : Math.min(idx, filtered.length - 1)));
  }, [filtered.length]);

  useEffect(() => {
    itemRefs.current[activeIdx]?.scrollIntoView({ block: "nearest" });
  }, [activeIdx, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((idx) => (filtered.length ? (idx + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((idx) => (filtered.length ? (idx - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === "Enter" && filtered[activeIdx]) {
        e.preventDefault();
        const item = filtered[activeIdx];
        onClose();
        item.run();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, filtered, activeIdx, onClose]);

  if (!open) return null;

  const renderIcon = (kind: PaletteItem["icon"]) => {
    const cls = "shrink-0 text-[var(--text-secondary)]";
    switch (kind) {
      case "chart":
        return <ChartBar size={16} weight="duotone" className="shrink-0 text-[var(--accent-solid)]" />;
      case "pdf":
        return <FilePdf size={16} weight="duotone" className="shrink-0 text-[var(--accent-solid)]" />;
      case "file":
        return <FileText size={16} weight="duotone" className={cls} />;
      case "briefing":
        return <Headphones size={16} weight="duotone" className="shrink-0 text-[var(--accent-solid)]" />;
      case "upload":
        return <UploadSimple size={16} weight="bold" className={cls} />;
      case "sync":
        return <ArrowsClockwise size={16} weight="bold" className={cls} />;
      case "safety":
        return <LockSimple size={16} weight="bold" className={cls} />;
      case "attack":
        return <ShieldWarning size={16} weight="bold" className={cls} />;
      case "snapshot":
        return <Camera size={16} weight="duotone" className={cls} />;
      case "files":
        return <FolderSimple size={16} weight="duotone" className={cls} />;
      case "memory":
        return <Brain size={16} weight="duotone" className={cls} />;
      case "chat":
        return <ChatCircleText size={16} weight="duotone" className={cls} />;
      case "theme":
        return darkMode ? <Sun size={16} weight="bold" className={cls} /> : <Moon size={16} weight="bold" className={cls} />;
    }
  };

  let runningIndex = -1;
  const groups: Array<PaletteItem["group"]> = [
    "Actions",
    "Past conversations",
    "Your Box files",
    "Workspace & safety",
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-[55] flex items-start justify-center bg-[var(--bg-backdrop)] px-3 pt-[8dvh] backdrop-blur-md sm:px-4 sm:pt-[12dvh]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[560px] overflow-hidden rounded-[22px] bg-[var(--bg-surface)]"
        style={{ boxShadow: "var(--shadow-drawer)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5">
          <MagnifyingGlass size={17} weight="bold" className="shrink-0 text-[var(--text-tertiary)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search actions, Box files, or safety tools…"
            className="flex-1 bg-transparent text-[16px] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none sm:text-[14.5px]"
          />
          <kbd className="font-mono-num rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-tertiary)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-[56dvh] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--text-secondary)]">
              No matching actions or files.
            </p>
          ) : (
            groups.map((grp) => {
              const subset = filtered.filter((i) => i.group === grp);
              if (subset.length === 0) return null;
              return (
                <div key={grp} className="mb-2 last:mb-0">
                  <p className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-tertiary)]">
                    {grp}
                  </p>
                  {subset.map((item) => {
                    runningIndex += 1;
                    const idx = runningIndex;
                    const active = idx === activeIdx;
                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          itemRefs.current[idx] = el;
                        }}
                        type="button"
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => {
                          onClose();
                          item.run();
                        }}
                        className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left ${
                          active ? "bg-[var(--accent-soft)]" : "bg-transparent"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          {renderIcon(item.icon)}
                          <span
                            className={`truncate text-[13.5px] font-medium ${
                              active ? "text-[var(--accent-text)]" : "text-[var(--text-primary)]"
                            }`}
                          >
                            {item.label}
                          </span>
                        </div>
                        {item.hint && (
                          <span className="shrink-0 text-[11.5px] text-[var(--text-tertiary)]">
                            {item.hint}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
