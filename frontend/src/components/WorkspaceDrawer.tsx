import { useEffect, useRef, useState } from "react";
import {
  ArrowSquareOut,
  ArrowsClockwise,
  ChartBar,
  Check,
  DownloadSimple,
  FileCsv,
  FilePdf,
  Headphones,
  UploadSimple,
  Warning,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { AudioBar } from "./AudioBar";
import { FileTypeIcon, formatCategory } from "./FileTypeIcon";
import type {
  ArtifactItem,
  BriefingItem,
  ChatThread,
  CheckpointItem,
  GatewayEvent,
  MemoryItem,
  SecurityIncident,
  SecurityProbeResult,
  SystemStatus,
  VaultDocument,
} from "../types";

export type DrawerTab = "files" | "memory" | "briefings" | "safety";

interface WorkspaceDrawerProps {
  open: boolean;
  tab: DrawerTab;
  onTabChange: (tab: DrawerTab) => void;
  onClose: () => void;
  status: SystemStatus | null;
  documents: VaultDocument[];
  artifacts: ArtifactItem[];
  briefings: BriefingItem[];
  incidents: SecurityIncident[];
  memories: MemoryItem[];
  threads: ChatThread[];
  activeThreadId: string | null;
  gatewayEvents: GatewayEvent[];
  probeResult: SecurityProbeResult | null;
  busyAction: string | null;
  onUploadFile: (file: File) => void;
  onSyncBox: () => void;
  onGenerateBriefing: () => void;
  onRunProbe: () => void;
  onCreateCheckpoint: () => void;
  onRestoreCheckpoint: (id: string) => void;
  onTestSafety: () => void;
  onInspectImage: (url: string, title: string) => void;
  onPeekDocument: (doc: VaultDocument) => void;
  onAddMemory: (content: string, kind: "fact" | "reminder", dueDate: string) => Promise<void>;
  onToggleMemory: (mem: MemoryItem) => void;
  onDeleteMemory: (id: number) => void;
  onBackupMemories: () => Promise<void>;
  onSelectThread: (threadId: string) => void;
  onNewChat: () => void;
  onDeleteThread: (threadId: string) => void;
}

function formatTimestamp(raw?: string | number): string {
  if (!raw) return "";
  const num = typeof raw === "number" ? raw : Number(raw);
  const d = Number.isFinite(num)
    ? new Date(num > 1e12 ? num : num * 1000)
    : new Date(String(raw));
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function describeCheckpoint(cp: CheckpointItem): { title: string; meta: string } {
  const comment = (cp.comment || "").trim();
  const timeStr = formatTimestamp(cp.created_at ?? cp.create_time);
  const shortId = cp.id.startsWith("pre-ingest-") ? "auto" : cp.id;

  let title = "Workspace snapshot";
  if (cp.id.startsWith("pre-ingest-") || comment.startsWith("pre-ingest-")) {
    title = "Before file sync";
  } else if (comment.startsWith("snapshot-")) {
    title = "Manual snapshot";
  } else if (comment.includes("baseline")) {
    title = "Initial setup";
  } else if (/^v\d+$/.test(cp.id)) {
    title = `Snapshot ${cp.id}`;
  }

  const metaParts = [shortId !== "auto" && !title.endsWith(shortId) ? shortId : "", timeStr].filter(
    Boolean
  );
  return {
    title,
    meta: metaParts.join(" · ") || "Saved automatically",
  };
}

function describeGatewayEvent(ev: GatewayEvent): { provider: string; action: string } {
  const rawProv = (ev.provider || "").toLowerCase();
  const path = ev.path || "";

  let provider = ev.provider.split(" ")[0] || "Gateway";
  if (rawProv.includes("gemini") || rawProv.includes("google")) provider = "Gemini";
  else if (rawProv.includes("box")) provider = "Box";
  else if (rawProv.includes("pinecone")) provider = "Pinecone";
  else if (rawProv.includes("deepgram")) provider = "Deepgram";
  else if (rawProv.includes("sprite-env")) provider = "Sprite";
  else if (rawProv.includes("sprite-egress")) provider = "Egress";

  if (rawProv.includes("sprite-env") && path.startsWith("create/")) return { provider, action: "Save snapshot" };
  if (rawProv.includes("sprite-egress")) return { provider, action: `Blocked ${path.replace(/^https?:\/\//, "")}` };
  if (path.includes("generateContent")) return { provider, action: "Generate reply" };
  if (path.includes("/collaborations")) return { provider, action: "GET /collaborations" };
  if (path.includes("/shared_items")) return { provider, action: "GET /shared_items" };
  if (path.includes("/web_links")) return { provider, action: "GET /web_links" };
  if (path.includes("/upload/files")) return { provider, action: "Upload file" };
  if (path.includes("/folders/") && path.includes("/items")) return { provider, action: "List folder" };
  if (path.includes("/folders")) return { provider, action: `${ev.method} folder` };
  if (path.includes("/files/") && path.includes("/content")) return { provider, action: "Download file" };
  if (path.includes("/embed")) return { provider, action: "Embed text" };
  if (path.includes("/rerank")) return { provider, action: "Rerank results" };
  if (path.endsWith("/query") || path.includes("/vectors/query")) return { provider, action: "Search memory" };
  if (path.includes("/vectors/upsert")) return { provider, action: "Index memory" };
  if (path.includes("/vectors/delete")) return { provider, action: "Forget memory" };
  if (path.includes("/v1/speak")) return { provider, action: "Synthesize speech" };
  if (path.includes("/v1/listen")) return { provider, action: "Transcribe audio" };

  const compactPath = path.length > 26 ? `${path.slice(0, 26)}…` : path;
  return { provider, action: `${ev.method} ${compactPath}` };
}

export function WorkspaceDrawer({
  open,
  tab,
  onTabChange,
  onClose,
  status,
  documents,
  artifacts,
  briefings,
  incidents,
  memories,
  threads,
  activeThreadId,
  gatewayEvents,
  probeResult,
  busyAction,
  onUploadFile,
  onSyncBox,
  onGenerateBriefing,
  onRunProbe,
  onCreateCheckpoint,
  onRestoreCheckpoint,
  onTestSafety,
  onInspectImage,
  onPeekDocument,
  onAddMemory,
  onToggleMemory,
  onDeleteMemory,
  onBackupMemories,
  onSelectThread,
  onNewChat,
  onDeleteThread,
}: WorkspaceDrawerProps) {
  const [fileFilter, setFileFilter] = useState<"ready" | "created" | "blocked">("ready");
  const [logMode, setLogMode] = useState<"gateway" | "network">("gateway");
  const [showAllSnapshots, setShowAllSnapshots] = useState(false);
  const [expandedBriefingId, setExpandedBriefingId] = useState<number | null>(null);
  const [addingMemory, setAddingMemory] = useState(false);
  const [memKind, setMemKind] = useState<"reminder" | "fact">("reminder");
  const [memText, setMemText] = useState("");
  const [memDue, setMemDue] = useState("");
  const [savingMem, setSavingMem] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [backedUp, setBackedUp] = useState(false);
  const backupTimerRef = useRef<number | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (backupTimerRef.current !== null) window.clearTimeout(backupTimerRef.current);
    };
  }, []);

  if (!open) return null;

  const readyDocs = documents.filter((d) => d.trust_status === "verified");
  const blockedDocs = documents.filter((d) => d.trust_status === "quarantined");
  const reminders = memories.filter((m) => m.kind === "reminder");
  const facts = memories.filter((m) => m.kind === "fact");
  const activeMemoryCount = memories.filter((m) => m.status === "active").length;
  const env = status?.environment;
  const conns = status?.connectors;
  const checkpoints = status?.checkpoints ?? [];
  const visibleCheckpoints = showAllSnapshots ? checkpoints.slice(0, 10) : checkpoints.slice(0, 3);
  const hasDenyEgressRule = (status?.network_policy?.rules ?? []).some(
    (r) => String(r.action || "").toLowerCase() === "deny"
  );
  const flyAuditEvents = (status?.egress_audit ?? []).filter(
    (r) => r.type !== "egress_audit_status"
  );
  const blockedGatewayEvents = gatewayEvents.filter((ev) => ev.blocked || ev.status_code === 403);
  const totalBlockedCount = flyAuditEvents.length + blockedGatewayEvents.length;
  const briefingCron = (status?.automations ?? []).find((a) => a.name === "morning-briefing") ?? status?.automations?.[0];
  const llmLabel = conns?.llm_provider
    ? conns.llm_provider.charAt(0).toUpperCase() + conns.llm_provider.slice(1)
    : "LLM";
  const probeAllPassed = probeResult
    ? probeResult.environment.secret_env_vars_found === 0 &&
      probeResult.egress_probe.blocked &&
      probeResult.box_policy_probe.blocked
    : false;
  const boxSharingBlocked = probeResult
    ? probeResult.box_policy_probe.blocked
    : blockedGatewayEvents.some((ev) => ev.path.includes("/collaborations") || ev.path.includes("/shared_items"));

  const connectedApps = [
    { name: "Box", role: "OAuth · /Vault & /Organized", ok: !!conns?.has_box },
    { name: "Pinecone", role: "Embed + Rerank · 2 namespaces", ok: !!conns?.has_pinecone },
    { name: "Deepgram", role: "Nova-3 STT · Aura-2 TTS", ok: !!conns?.has_deepgram },
    { name: llmLabel, role: "Reasoning & Vision OCR", ok: !!conns?.llm_provider },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Workspace panel"
      className="fixed inset-0 z-40 flex justify-end bg-[var(--bg-backdrop)] p-0 backdrop-blur-xs sm:p-3"
      onClick={onClose}
    >
      <aside
        className="enter-drawer flex h-dvh w-full flex-col overflow-hidden rounded-none bg-[var(--bg-surface)] sm:h-full sm:max-w-[456px] sm:rounded-[20px]"
        style={{ boxShadow: "var(--shadow-drawer)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Editorial Header + Integrated Underlined Tab Bar */}
        <div className="safe-pt shrink-0 border-b border-[var(--border-subtle)] px-5 pt-4 sm:px-6 sm:pt-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[15.5px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              Workspace
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close workspace panel"
              className="pressable hover-surface -mr-1.5 flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
            >
              <X size={16} weight="bold" />
            </button>
          </div>

          <nav
            className="no-scrollbar mt-3 flex items-center gap-3.5 overflow-x-auto overflow-y-hidden whitespace-nowrap sm:gap-6"
            aria-label="Workspace sections"
          >
            {(
              [
                { id: "files", label: "Files", count: readyDocs.length },
                { id: "memory", label: "Memory", count: activeMemoryCount },
                { id: "briefings", label: "Briefings", count: briefings.length },
                { id: "safety", label: "Safety", count: null },
              ] as const
            ).map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onTabChange(t.id)}
                  className={`relative pb-2.5 text-[13px] font-medium transition-colors ${
                    active
                      ? "text-[var(--text-primary)]"
                      : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
                  }`}
                >
                  <span>{t.label}</span>
                  {t.count !== null && t.count > 0 && (
                    <span className="font-mono-num ml-1.5 text-[11px] text-[var(--text-tertiary)]">
                      {t.count}
                    </span>
                  )}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-[1.5px] rounded-full bg-[var(--text-primary)]" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Scrollable Content Surface */}
        <div className="safe-pb flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {/* FILES TAB */}
          {tab === "files" && (
            <div>
              {/* Understated sub-filter */}
              <div className="mb-4 flex items-center gap-4 text-[12.5px]">
                {(
                  [
                    { id: "ready", label: "Documents", count: readyDocs.length },
                    { id: "created", label: "Created", count: artifacts.length },
                    { id: "blocked", label: "Blocked", count: blockedDocs.length },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFileFilter(f.id)}
                    className={`transition-colors ${
                      fileFilter === f.id
                        ? "font-semibold text-[var(--text-primary)]"
                        : "font-medium text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
                    }`}
                  >
                    {f.label}
                    <span className="font-mono-num ml-1 text-[11px] opacity-70">{f.count}</span>
                  </button>
                ))}
              </div>

              {fileFilter === "ready" && (
                <div>
                  {readyDocs.length === 0 ? (
                    <div className="border-t border-[var(--border-subtle)] py-10 text-center">
                      <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                        No files synced yet
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        Upload a receipt, contract, or audio memo to get started.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                      {readyDocs.map((doc) => (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => onPeekDocument(doc)}
                          className="hover-surface -mx-5 block w-[calc(100%+2.5rem)] cursor-pointer px-5 py-3.5 text-left transition-colors sm:-mx-6 sm:w-[calc(100%+3rem)] sm:px-6"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex min-w-0 items-start gap-2.5">
                              <FileTypeIcon
                                filename={doc.name}
                                size={17}
                                className="mt-0.5 shrink-0 text-[var(--accent-solid)]"
                              />
                              <div className="min-w-0">
                                <p className="truncate text-[13.5px] font-medium text-[var(--text-primary)]">
                                  {doc.name}
                                </p>
                                <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[var(--text-tertiary)]">
                                  <span className="capitalize">{formatCategory(doc.category)}</span>
                                  <span>·</span>
                                  <span className="font-mono-num text-[11px]">Box /Vault</span>
                                  {doc.pinecone_indexed && (
                                    <>
                                      <span>·</span>
                                      <span className="font-mono-num text-[11px]">verified-vault</span>
                                    </>
                                  )}
                                </p>
                              </div>
                            </div>
                            {typeof doc.metadata?.amount_usd === "number" && (
                              <span className="font-mono-num shrink-0 text-[12.5px] font-medium text-[var(--text-primary)]">
                                $
                                {doc.metadata.amount_usd.toLocaleString("en-US", {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}
                              </span>
                            )}
                          </div>
                          <p className="mt-1.5 pl-[27px] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                            {doc.summary}
                          </p>
                          {doc.metadata?.key_warning && (
                            <div className="mt-2 ml-[27px] flex items-start gap-1.5 text-[12px] text-[var(--status-warn-text)]">
                              <Warning size={13} weight="fill" className="mt-0.5 shrink-0" />
                              <span>{doc.metadata.key_warning}</span>
                            </div>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {fileFilter === "created" && (
                <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                  {artifacts.length === 0 ? (
                    <p className="py-10 text-center text-xs text-[var(--text-secondary)]">
                      Charts, spreadsheets, PDFs, and audio briefings appear here.
                    </p>
                  ) : (
                    artifacts.map((art) => (
                      <article key={art.id} className="py-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            {art.kind === "chart" ? (
                              <ChartBar size={15} weight="duotone" className="shrink-0 text-[var(--accent-solid)]" />
                            ) : art.kind === "audio" ? (
                              <Headphones size={15} weight="duotone" className="shrink-0 text-[var(--accent-solid)]" />
                            ) : art.kind === "pdf" ? (
                              <FilePdf size={15} weight="duotone" className="shrink-0 text-[var(--accent-solid)]" />
                            ) : (
                              <FileCsv size={15} weight="duotone" className="shrink-0 text-[var(--accent-solid)]" />
                            )}
                            <span className="truncate font-mono-num text-[12.5px] font-medium text-[var(--text-primary)]">
                              {art.name}
                            </span>
                          </div>
                          {art.box_file_id && (
                            <a
                              href={`https://app.box.com/file/${encodeURIComponent(art.box_file_id)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[var(--text-tertiary)] hover:text-[var(--accent-text)]"
                            >
                              Box
                              <ArrowSquareOut size={11} weight="bold" />
                            </a>
                          )}
                        </div>

                        {art.kind === "chart" && (
                          <button
                            type="button"
                            onClick={() =>
                              onInspectImage(
                                `/api/artifacts/${encodeURIComponent(art.name)}?v=${art.id}`,
                                art.name
                              )
                            }
                            className="pressable framed-media mt-2.5 block w-full overflow-hidden rounded-xl bg-white p-2"
                          >
                            <img
                              src={`/api/artifacts/${encodeURIComponent(art.name)}?v=${art.id}`}
                              alt={art.name}
                              className="h-36 w-full object-contain"
                            />
                          </button>
                        )}

                        {art.kind === "audio" && (
                          <div className="mt-2.5">
                            <AudioBar
                              src={`/api/artifacts/${encodeURIComponent(art.name)}`}
                              compact
                            />
                          </div>
                        )}

                        {(art.kind === "csv" || art.kind === "report" || art.kind === "pdf") && (
                          <div className="mt-2 flex items-center gap-4 pl-[23px]">
                            {art.kind === "pdf" && (
                              <a
                                href={`/api/artifacts/${encodeURIComponent(art.name)}?v=${art.id}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-xs font-medium text-[var(--accent-text)] hover:underline"
                              >
                                Open PDF
                              </a>
                            )}
                            <a
                              href={`/api/artifacts/${encodeURIComponent(art.name)}?v=${art.id}`}
                              download={art.name}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            >
                              <DownloadSimple size={13} weight="bold" />
                              Download
                            </a>
                          </div>
                        )}
                      </article>
                    ))
                  )}
                </div>
              )}

              {fileFilter === "blocked" && (
                <div className="border-t border-[var(--border-subtle)]">
                  {blockedDocs.length === 0 ? (
                    <div className="py-10 text-center">
                      <Check size={18} weight="bold" className="mx-auto text-[var(--text-tertiary)]" />
                      <p className="mt-2 text-xs font-medium text-[var(--text-secondary)]">
                        No suspicious files found
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--border-subtle)]">
                      {blockedDocs.map((doc) => {
                        const matchedIncident = incidents.find(
                          (inc) => inc.id === doc.metadata?.incident_id || inc.filename === doc.name
                        );
                        return (
                          <article key={doc.id} className="py-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2">
                                <WarningCircle
                                  size={15}
                                  weight="fill"
                                  className="shrink-0 text-[var(--status-danger-text)]"
                                />
                                <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                                  {doc.name}
                                </p>
                              </div>
                              <span className="font-mono-num shrink-0 text-[10.5px] text-[var(--text-tertiary)]">
                                0 vectors
                              </span>
                            </div>
                            <p className="mt-1 pl-[23px] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                              Quarantined before Pinecone indexing. Saved forensic incident report to Box /Quarantine.
                            </p>
                            {matchedIncident?.injection_excerpt && (
                              <p className="font-mono-num mt-2 ml-[23px] break-words rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-2.5 py-1.5 text-[11px] text-[var(--status-danger-text)]">
                                “{matchedIncident.injection_excerpt.slice(0, 180)}”
                              </p>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* MEMORY & CONVERSATIONS TAB */}
          {tab === "memory" && (
            <div className="space-y-8">
              {/* 1. Reminders */}
              <section>
                <div className="mb-2.5 flex items-baseline justify-between gap-2">
                  <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                    Reminders
                  </h3>
                  <button
                    type="button"
                    onClick={() => setAddingMemory((v) => !v)}
                    className="pressable text-[12px] font-medium text-[var(--accent-text)] hover:underline"
                  >
                    {addingMemory ? "Cancel" : "Add note or reminder"}
                  </button>
                </div>

                {addingMemory && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!memText.trim() || savingMem) return;
                      setSavingMem(true);
                      void onAddMemory(memText.trim(), memKind, memKind === "reminder" ? memDue : "")
                        .then(() => {
                          setMemText("");
                          setMemDue("");
                          setAddingMemory(false);
                        })
                        .finally(() => setSavingMem(false));
                    }}
                    className="enter-up mb-3 space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3"
                  >
                    <div className="flex items-center gap-3 text-xs">
                      <button
                        type="button"
                        onClick={() => setMemKind("reminder")}
                        className={
                          memKind === "reminder"
                            ? "font-semibold text-[var(--text-primary)]"
                            : "font-medium text-[var(--text-tertiary)]"
                        }
                      >
                        Reminder
                      </button>
                      <button
                        type="button"
                        onClick={() => setMemKind("fact")}
                        className={
                          memKind === "fact"
                            ? "font-semibold text-[var(--text-primary)]"
                            : "font-medium text-[var(--text-tertiary)]"
                        }
                      >
                        Personal fact
                      </button>
                    </div>
                    <input
                      type="text"
                      value={memText}
                      onChange={(e) => setMemText(e.target.value)}
                      placeholder={
                        memKind === "reminder"
                          ? "e.g. Send Q4 SF receipts to CPA Priya before Jan 15"
                          : "e.g. CPA email is priya@baytax.com"
                      }
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-[16px] text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none sm:text-[13px]"
                    />
                    <div className="flex items-center justify-between gap-2">
                      {memKind === "reminder" ? (
                        <input
                          type="date"
                          value={memDue}
                          onChange={(e) => setMemDue(e.target.value)}
                          className="font-mono-num rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[16px] text-[var(--text-secondary)] focus:outline-none sm:text-xs"
                        />
                      ) : (
                        <span className="text-[11px] text-[var(--text-tertiary)]">
                          Remembered across all chats
                        </span>
                      )}
                      <button
                        type="submit"
                        disabled={!memText.trim() || savingMem}
                        className="pressable h-8 rounded-[9px] bg-[var(--accent-solid)] px-3.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
                      >
                        {savingMem ? "Saving…" : "Save"}
                      </button>
                    </div>
                  </form>
                )}

                {reminders.length === 0 ? (
                  <p className="border-y border-[var(--border-subtle)] py-4 text-[12.5px] text-[var(--text-tertiary)]">
                    Say “remind me to…” in chat and Briefcase tracks it here and in your morning briefing.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                    {reminders.map((rem) => {
                      const done = rem.status === "done";
                      return (
                        <div
                          key={rem.id}
                          className="flex items-start justify-between gap-3 py-2.5"
                        >
                          <button
                            type="button"
                            onClick={() => onToggleMemory(rem)}
                            className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                          >
                            <span
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                done
                                  ? "border-[var(--accent-solid)] bg-[var(--accent-solid)] text-white"
                                  : "border-[var(--border-strong)] bg-[var(--bg-surface)]"
                              }`}
                            >
                              {done && <Check size={10} weight="bold" />}
                            </span>
                            <div className="min-w-0">
                              <p
                                className={`text-[13px] leading-snug ${
                                  done
                                    ? "text-[var(--text-tertiary)] line-through"
                                    : "font-medium text-[var(--text-primary)]"
                                }`}
                              >
                                {rem.content}
                              </p>
                              {rem.due_date && (
                                <p className="font-mono-num mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                                  Due {rem.due_date}
                                </p>
                              )}
                            </div>
                          </button>
                          <button
                            type="button"
                            aria-label="Delete reminder"
                            onClick={() => onDeleteMemory(rem.id)}
                            className="pressable shrink-0 rounded-md p-1 text-[var(--text-tertiary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                          >
                            <X size={13} weight="bold" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 2. Saved Facts & Preferences */}
              <section>
                <div className="mb-2.5 flex items-baseline justify-between gap-2">
                  <div>
                    <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                      Saved facts
                    </h3>
                    <p className="font-mono-num text-[10.5px] text-[var(--text-tertiary)]">
                      SQLite + Pinecone personal-memory
                    </p>
                  </div>
                  {conns?.has_box && memories.length > 0 && (
                    <button
                      type="button"
                      disabled={backingUp}
                      onClick={() => {
                        if (backingUp) return;
                        setBackingUp(true);
                        void onBackupMemories()
                          .then(() => {
                            setBackedUp(true);
                            if (backupTimerRef.current !== null) window.clearTimeout(backupTimerRef.current);
                            backupTimerRef.current = window.setTimeout(() => setBackedUp(false), 3200);
                          })
                          .finally(() => setBackingUp(false));
                      }}
                      className={`pressable inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium disabled:opacity-50 ${
                        backedUp
                          ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {backedUp && <Check size={11} weight="bold" />}
                      {backingUp ? "Backing up…" : backedUp ? "Saved to Box" : "Back up to Box"}
                    </button>
                  )}
                </div>

                {facts.length === 0 ? (
                  <p className="border-y border-[var(--border-subtle)] py-4 text-[12.5px] text-[var(--text-tertiary)]">
                    Preferences, contacts, and personal details you share in conversation appear here.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                    {facts.map((fact) => (
                      <div
                        key={fact.id}
                        className="flex items-start justify-between gap-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-[13px] leading-snug text-[var(--text-primary)]">
                            {fact.content}
                          </p>
                          <p className="mt-0.5 text-[11px] capitalize text-[var(--text-tertiary)]">
                            {formatCategory(fact.category)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteMemory(fact.id)}
                          className="pressable shrink-0 rounded-md px-2 py-1 text-[11.5px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                        >
                          Forget
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* 3. Past Conversations */}
              <section>
                <div className="mb-2.5 flex items-baseline justify-between gap-2">
                  <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                    Conversations
                  </h3>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => {
                      onNewChat();
                      onClose();
                    }}
                    className="pressable text-[12px] font-medium text-[var(--accent-text)] hover:underline disabled:opacity-45"
                  >
                    New chat
                  </button>
                </div>

                {threads.length === 0 ? (
                  <p className="border-y border-[var(--border-subtle)] py-4 text-[12.5px] text-[var(--text-tertiary)]">
                    Your conversations are saved automatically so you can return to them anytime.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                    {threads.map((th) => {
                      const isCurrent = th.id === activeThreadId;
                      return (
                        <div
                          key={th.id}
                          className="flex items-center justify-between gap-2 py-2.5"
                        >
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => {
                              onSelectThread(th.id);
                              onClose();
                            }}
                            className="min-w-0 flex-1 text-left disabled:opacity-50"
                          >
                            <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                              {th.title}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                              {isCurrent ? "Current · " : ""}
                              {th.message_count} {th.message_count === 1 ? "message" : "messages"}
                              {th.updated_at ? ` · ${formatTimestamp(th.updated_at)}` : ""}
                            </p>
                          </button>
                          <button
                            type="button"
                            aria-label="Delete conversation"
                            onClick={() => onDeleteThread(th.id)}
                            className="pressable shrink-0 rounded-md p-1 text-[var(--text-tertiary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                          >
                            <X size={13} weight="bold" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* BRIEFINGS TAB */}
          {tab === "briefings" && (
            <div>
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
                <div>
                  <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                    Daily catch-up
                  </p>
                  <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                    Deepgram Aura-2 · normalized with ffmpeg · saved to Box /Briefings.
                  </p>
                  {briefingCron && (
                    <p className="font-mono-num mt-1.5 text-[11px] text-[var(--text-tertiary)]">
                      Cron 07:30 UTC · sleep_if_woken
                      {briefingCron.last_finished_at
                        ? ` · last run ${formatTimestamp(String(briefingCron.last_finished_at))} (exit ${String(briefingCron.last_exit_code ?? 0)})`
                        : ""}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={onGenerateBriefing}
                  className="pressable h-8 shrink-0 rounded-[10px] bg-[var(--accent-solid)] px-3.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
                >
                  {busyAction === "briefing" ? "Recording…" : "Record now"}
                </button>
              </div>

              {briefings.length === 0 ? (
                <p className="py-10 text-center text-xs text-[var(--text-secondary)]">
                  No morning briefings recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {briefings.map((b) => (
                    <article key={b.id} className="py-4">
                      <div className="flex items-baseline justify-between gap-2">
                        <div>
                          <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                            {b.title}
                          </p>
                          <p className="mt-0.5 text-[11.5px] text-[var(--text-tertiary)]">
                            {b.docs_count} {b.docs_count === 1 ? "file" : "files"} ·{" "}
                            {b.incidents_count} {b.incidents_count === 1 ? "threat" : "threats"} blocked
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedBriefingId((cur) => (cur === b.id ? null : b.id))
                          }
                          className="pressable text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          {expandedBriefingId === b.id ? "Hide transcript" : "Transcript"}
                        </button>
                      </div>

                      {b.audio_filename && (
                        <div className="mt-3">
                          <AudioBar src={`/api/artifacts/${encodeURIComponent(b.audio_filename)}`} />
                        </div>
                      )}

                      {expandedBriefingId === b.id && (
                        <p className="mt-3 rounded-xl bg-[var(--bg-subtle)] p-3.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                          {b.script_text}
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SAFETY TAB — Clean Linear / Apple Settings Hierarchy */}
          {tab === "safety" && (
            <div className="space-y-8">
              {/* 1. Isolation & Controls */}
              <section>
                <div className="mb-3">
                  <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                    Isolation
                  </h3>
                  <p className="mt-0.5 text-[12px] text-[var(--text-tertiary)]">
                    Hardware-isolated workspace with zero stored keys.
                  </p>
                </div>

                <dl className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                  <div className="flex items-center justify-between gap-4 py-2.5">
                    <div>
                      <dt className="text-[13px] font-medium text-[var(--text-primary)]">
                        Stored credentials
                      </dt>
                      <dd className="text-[11.5px] text-[var(--text-tertiary)]">
                        Secrets in workspace environment
                      </dd>
                    </div>
                    <span className="font-mono-num text-[13px] font-medium text-[var(--text-primary)]">
                      {env ? env.secret_env_vars_found : 0}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-4 py-2.5">
                    <div>
                      <dt className="text-[13px] font-medium text-[var(--text-primary)]">
                        Outbound internet
                      </dt>
                      <dd className="text-[11.5px] text-[var(--text-tertiary)]">
                        Host-level network egress
                      </dd>
                    </div>
                    <span className="text-[13px] font-medium text-[var(--text-primary)]">
                      {hasDenyEgressRule ? "Blocked" : "Default"}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-4 py-2.5">
                    <div>
                      <dt className="text-[13px] font-medium text-[var(--text-primary)]">
                        Box sharing
                      </dt>
                      <dd className="text-[11.5px] text-[var(--text-tertiary)]">
                        Collaborations & public links
                      </dd>
                    </div>
                    <span className="font-mono-num text-[13px] font-medium text-[var(--text-primary)]">
                      {!conns?.has_box
                        ? "Offline"
                        : boxSharingBlocked
                          ? "Blocked (403)"
                          : "Unverified"}
                    </span>
                  </div>
                </dl>

                {probeResult && (
                  <div className="enter-up mt-3 rounded-[10px] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                    <p className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                      {probeAllPassed ? (
                        <Check size={13} weight="bold" className="text-[var(--accent-solid)]" />
                      ) : (
                        <WarningCircle size={13} weight="fill" className="text-[var(--status-danger-text)]" />
                      )}
                      {probeAllPassed ? "All checks passed" : "Attention required"}
                    </p>
                    <p className="mt-0.5 text-[11.5px]">
                      {probeResult.environment.secret_env_vars_found} secrets stored ·{" "}
                      <span className="font-mono-num text-[var(--text-primary)]">evil.example</span>{" "}
                      {probeResult.egress_probe.blocked
                        ? `blocked (${probeResult.egress_probe.latency_ms}ms)`
                        : "reachable"}{" "}
                      · Box sharing HTTP {probeResult.box_policy_probe.status_code}.
                    </p>
                  </div>
                )}

                {env && (
                  <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-num text-[11px] text-[var(--text-tertiary)]">
                    <span>Sprite {conns?.sprite_name || env.hostname}</span>
                    <span>·</span>
                    <span>{env.disk_free_gb} GB free</span>
                    <span>·</span>
                    <span>
                      {[
                        env.linux_tools?.pdftotext && "pdftotext",
                        env.linux_tools?.ffmpeg && "ffmpeg",
                        env.linux_tools?.python3 && "python3",
                        env.linux_tools?.sprite_env && "sprite-env",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                )}

                <div className="mt-3.5 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={onRunProbe}
                    className="pressable hover-surface h-9 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[12.5px] font-medium text-[var(--text-primary)] disabled:opacity-45"
                  >
                    {busyAction === "probe" ? "Verifying…" : "Verify locks"}
                  </button>
                  <button
                    type="button"
                    disabled={!conns?.has_box || busyAction !== null}
                    onClick={() => {
                      onClose();
                      onTestSafety();
                    }}
                    className="pressable hover-surface h-9 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[12.5px] font-medium text-[var(--text-primary)] disabled:opacity-45"
                  >
                    Simulate threat
                  </button>
                </div>
              </section>

              {/* 2. Connected Services — Clean Flush List */}
              <section>
                <div className="mb-2.5 flex items-baseline justify-between gap-2">
                  <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                    Connectors
                  </h3>
                  <span className="text-[11.5px] text-[var(--text-tertiary)]">
                    Sprites Gateway
                  </span>
                </div>

                <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                  {connectedApps.map((app) => (
                    <div
                      key={app.name}
                      className="flex items-center justify-between gap-4 py-2.5"
                    >
                      <div className="flex items-baseline gap-2 min-w-0">
                        <span className="text-[13px] font-medium text-[var(--text-primary)]">
                          {app.name}
                        </span>
                        <span className="truncate text-[12px] text-[var(--text-tertiary)]">
                          {app.role}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 text-[12px] font-medium ${
                          app.ok ? "text-[var(--text-secondary)]" : "text-[var(--text-tertiary)]"
                        }`}
                      >
                        {app.ok ? "Active" : "Offline"}
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              {/* 3. Restore Points — Clean Humanized List */}
              <section>
                <div className="mb-2.5 flex items-baseline justify-between gap-2">
                  <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                    Restore points
                  </h3>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={onCreateCheckpoint}
                    className="pressable text-[12px] font-medium text-[var(--accent-text)] hover:underline disabled:opacity-45"
                  >
                    {busyAction === "checkpoint" ? "Saving…" : "Save snapshot"}
                  </button>
                </div>

                {visibleCheckpoints.length === 0 ? (
                  <p className="border-y border-[var(--border-subtle)] py-4 text-xs text-[var(--text-tertiary)]">
                    No Sprite snapshots recorded yet.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                    {visibleCheckpoints.map((cp) => {
                      const info = describeCheckpoint(cp);
                      return (
                        <div
                          key={cp.id}
                          title={cp.comment || cp.id}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                              {info.title}
                            </p>
                            <p className="font-mono-num text-[11px] text-[var(--text-tertiary)]">
                              {info.meta}
                            </p>
                          </div>
                          {cp.can_restore === false ? (
                            <span className="shrink-0 text-[11.5px] font-medium text-[var(--text-tertiary)]">
                              Baseline
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => onRestoreCheckpoint(cp.id)}
                              className="pressable shrink-0 rounded-md px-2 py-1 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-45"
                            >
                              {busyAction === "restore" ? "Restoring…" : "Restore"}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {checkpoints.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setShowAllSnapshots((v) => !v)}
                    className="mt-2 text-[12px] font-medium text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                  >
                    {showAllSnapshots
                      ? "Show fewer"
                      : `Show ${Math.min(checkpoints.length, 10) - 3} earlier snapshots`}
                  </button>
                )}
              </section>

              {/* 4. Activity Ledger — Clean Tabular Rows, Zero Pink Bars */}
              <section>
                <div className="mb-2.5 flex items-baseline justify-between gap-2">
                  <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                    Activity
                  </h3>
                  <div className="flex items-center gap-3 text-[12px]">
                    <button
                      type="button"
                      onClick={() => setLogMode("gateway")}
                      className={
                        logMode === "gateway"
                          ? "font-semibold text-[var(--text-primary)]"
                          : "font-medium text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
                      }
                    >
                      Requests
                      <span className="font-mono-num ml-1 text-[11px] opacity-70">
                        {gatewayEvents.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLogMode("network")}
                      className={
                        logMode === "network"
                          ? "font-semibold text-[var(--text-primary)]"
                          : "font-medium text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
                      }
                    >
                      Blocked
                      <span className="font-mono-num ml-1 text-[11px] opacity-70">
                        {totalBlockedCount}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="max-h-[240px] divide-y divide-[var(--border-subtle)] overflow-y-auto border-y border-[var(--border-subtle)]">
                  {logMode === "gateway" ? (
                    gatewayEvents.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[var(--text-tertiary)]">
                        No gateway requests recorded yet.
                      </p>
                    ) : (
                      gatewayEvents.slice(0, 20).map((ev) => {
                        const isBlocked = ev.blocked || ev.status_code === 403;
                        const desc = describeGatewayEvent(ev);
                        return (
                          <div
                            key={ev.id}
                            className="flex items-center justify-between gap-3 py-2 text-[12px]"
                          >
                            <div className="flex min-w-0 items-baseline gap-2.5">
                              <span
                                className={`font-mono-num w-8 shrink-0 text-[11.5px] font-medium ${
                                  isBlocked
                                    ? "text-[var(--status-danger-text)]"
                                    : "text-[var(--text-tertiary)]"
                                }`}
                              >
                                {ev.status_code}
                              </span>
                              <span className="shrink-0 font-medium text-[var(--text-primary)]">
                                {desc.provider}
                              </span>
                              <span className="truncate text-[var(--text-secondary)]">
                                {desc.action}
                              </span>
                            </div>
                            <span className="font-mono-num shrink-0 text-[11px] text-[var(--text-tertiary)]">
                              {ev.latency_ms}ms
                            </span>
                          </div>
                        );
                      })
                    )
                  ) : totalBlockedCount === 0 ? (
                    <p className="py-6 text-center text-xs text-[var(--text-tertiary)]">
                      No blocked outbound or policy attempts recorded yet.
                    </p>
                  ) : (
                    <>
                      {blockedGatewayEvents.slice(0, 12).map((ev) => {
                        const desc = describeGatewayEvent(ev);
                        return (
                          <div
                            key={`blk-${ev.id}`}
                            className="flex items-center justify-between gap-3 py-2 text-[12px]"
                          >
                            <div className="flex min-w-0 items-baseline gap-2.5">
                              <span className="font-mono-num w-10 shrink-0 text-[11px] font-medium text-[var(--status-danger-text)]">
                                {ev.provider === "sprite-egress" ? "DENY" : "403"}
                              </span>
                              <span className="shrink-0 font-medium text-[var(--text-primary)]">
                                {desc.provider}
                              </span>
                              <span className="font-mono-num truncate text-[var(--text-secondary)]">
                                {desc.action}
                              </span>
                            </div>
                            <span className="font-mono-num shrink-0 text-[11px] text-[var(--text-tertiary)]">
                              {ev.latency_ms}ms
                            </span>
                          </div>
                        );
                      })}
                      {flyAuditEvents
                        .slice(-10)
                        .reverse()
                        .map((row, idx) => (
                          <div
                            key={`fly-${idx}`}
                            className="flex items-center justify-between gap-3 py-2 text-[12px]"
                          >
                            <div className="flex min-w-0 items-baseline gap-2.5">
                              <span className="font-mono-num w-10 shrink-0 text-[11px] font-medium text-[var(--status-danger-text)]">
                                DENY
                              </span>
                              <span className="font-mono-num truncate text-[var(--text-primary)]">
                                {String(row.authority || row.domain || row.host || "outbound")}
                              </span>
                            </div>
                            <span className="font-mono-num shrink-0 text-[11px] text-[var(--text-tertiary)]">
                              {String(row.protocol || "dns")}
                            </span>
                          </div>
                        ))}
                    </>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>

        {/* Sticky Footer Actions on Files Tab */}
        {tab === "files" && (
          <div className="safe-pb flex shrink-0 items-center gap-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 pt-3.5 sm:px-6 sm:py-3.5">
            <input
              ref={uploadRef}
              type="file"
              accept=".pdf,.docx,.txt,.md,.csv,.json,image/*,audio/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  onUploadFile(f);
                  e.target.value = "";
                }
              }}
            />
            <button
              type="button"
              disabled={!conns?.has_box || busyAction !== null}
              onClick={() => uploadRef.current?.click()}
              className="pressable inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--accent-solid)] px-3.5 text-[12.5px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
            >
              <UploadSimple size={14} weight="bold" />
              {busyAction === "upload" ? "Uploading…" : "Upload file"}
            </button>
            <button
              type="button"
              disabled={!conns?.has_box || busyAction !== null}
              onClick={onSyncBox}
              className="pressable hover-surface inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-[12.5px] font-medium text-[var(--text-primary)] disabled:opacity-45"
            >
              <ArrowsClockwise
                size={14}
                weight="bold"
                className={busyAction === "sync" ? "animate-spin" : ""}
              />
              {busyAction === "sync" ? "Syncing…" : "Sync Box"}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
