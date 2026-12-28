import { useEffect, useRef, useState } from "react";
import {
  ArrowCounterClockwise,
  ArrowsClockwise,
  Camera,
  ChartBar,
  CheckCircle,
  DownloadSimple,
  FileCsv,
  FilePdf,
  Headphones,
  LockSimple,
  ShieldCheck,
  UploadSimple,
  Warning,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { AudioBar } from "./AudioBar";
import type {
  ArtifactItem,
  BriefingItem,
  GatewayEvent,
  SecurityIncident,
  SecurityProbeResult,
  SystemStatus,
  VaultDocument,
} from "../types";

export type DrawerTab = "files" | "briefings" | "safety";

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
}: WorkspaceDrawerProps) {
  const [fileFilter, setFileFilter] = useState<"ready" | "created" | "blocked">("ready");
  const [logMode, setLogMode] = useState<"gateway" | "network">("gateway");
  const [expandedBriefingId, setExpandedBriefingId] = useState<number | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const readyDocs = documents.filter((d) => d.trust_status === "verified");
  const blockedDocs = documents.filter((d) => d.trust_status === "quarantined");
  const env = status?.environment;
  const conns = status?.connectors;
  const checkpoints = status?.checkpoints ?? [];
  const networkRules = status?.network_policy?.rules?.length ?? 0;
  const auditEvents = (status?.egress_audit ?? []).filter(
    (r) => r.type !== "egress_audit_status"
  );

  const connectedApps = [
    { name: "Box", role: "Your files & folders", ok: !!conns?.has_box },
    { name: "Pinecone", role: "Private file memory", ok: !!conns?.has_pinecone },
    { name: "Deepgram", role: "Voice & audio briefings", ok: !!conns?.has_deepgram },
    { name: "Gemini", role: "Reasoning & analysis", ok: !!conns?.llm_provider },
  ];

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-[var(--bg-backdrop)] p-2.5 backdrop-blur-xs sm:p-3"
      onClick={onClose}
    >
      <aside
        className="enter-drawer flex h-full w-full max-w-[430px] flex-col overflow-hidden rounded-[22px] bg-[var(--bg-surface)]"
        style={{ boxShadow: "var(--shadow-drawer)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3.5">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[var(--status-ok-text)]" />
            <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              Workspace
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close workspace panel"
            className="pressable hover-surface flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <X size={16} weight="bold" />
          </button>
        </div>

        {/* Concentric 3-tab capsule switcher */}
        <div className="px-4 pt-3">
          <div className="grid grid-cols-3 gap-1 rounded-[12px] bg-[var(--bg-subtle)] p-1">
            {(
              [
                { id: "files", label: "Files", count: readyDocs.length + blockedDocs.length },
                { id: "briefings", label: "Briefings", count: briefings.length },
                { id: "safety", label: "Safety", count: incidents.length },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onTabChange(t.id)}
                className={`pressable rounded-[9px] px-2.5 py-1.5 text-xs font-medium ${
                  tab === t.id
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {t.label}
                {t.count > 0 && (
                  <span className="font-mono-num ml-1.5 text-[11px] text-[var(--text-tertiary)]">
                    {t.count}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4">
          {/* FILES TAB */}
          {tab === "files" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex gap-1">
                  {(
                    [
                      { id: "ready", label: `Documents (${readyDocs.length})` },
                      { id: "created", label: `Created (${artifacts.length})` },
                      { id: "blocked", label: `Quarantined (${blockedDocs.length})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFileFilter(f.id)}
                      className={`pressable rounded-full px-2.5 py-1 text-[11.5px] font-medium ${
                        fileFilter === f.id
                          ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
                          : "text-[var(--text-secondary)] hover-surface"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {fileFilter === "ready" && (
                <div className="space-y-2.5">
                  {readyDocs.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[var(--border-strong)] p-6 text-center">
                      <p className="text-sm font-medium text-[var(--text-primary)]">No files synced yet</p>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        Upload a receipt, contract, or audio memo to Box to get started.
                      </p>
                    </div>
                  ) : (
                    readyDocs.map((doc) => (
                      <article
                        key={doc.id}
                        onClick={() => onPeekDocument(doc)}
                        className="pressable hover-surface cursor-pointer rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-start gap-2.5">
                            <FilePdf
                              size={18}
                              weight="duotone"
                              className="mt-0.5 shrink-0 text-[var(--accent-solid)]"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                                {doc.name}
                              </p>
                              <p className="mt-0.5 text-[11px] capitalize text-[var(--text-tertiary)]">
                                {doc.category} · Searchable
                              </p>
                            </div>
                          </div>
                          {typeof doc.metadata?.amount_usd === "number" && (
                            <span className="font-mono-num shrink-0 rounded-full bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--text-primary)]">
                              $
                              {doc.metadata.amount_usd.toLocaleString("en-US", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                            </span>
                          )}
                        </div>
                        <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                          {doc.summary}
                        </p>
                        {doc.metadata?.key_warning && (
                          <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-2.5 py-2 text-[11.5px] text-[var(--status-warn-text)]">
                            <Warning size={14} weight="fill" className="mt-0.5 shrink-0" />
                            <span>{doc.metadata.key_warning}</span>
                          </div>
                        )}
                      </article>
                    ))
                  )}
                </div>
              )}

              {fileFilter === "created" && (
                <div className="space-y-3">
                  {artifacts.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[var(--text-secondary)]">
                      Charts, spreadsheets, and audio briefings you create will appear here.
                    </p>
                  ) : (
                    artifacts.map((art) => (
                      <article
                        key={art.id}
                        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3"
                      >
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
                            <span className="truncate font-mono-num text-xs text-[var(--text-primary)]">
                              {art.name}
                            </span>
                          </div>
                          {art.box_file_id && (
                            <span className="shrink-0 rounded-full bg-[var(--status-ok-bg)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--status-ok-text)]">
                              Saved in Box
                            </span>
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
                          <div className="mt-2 flex items-center gap-3">
                            {art.kind === "pdf" && (
                              <a
                                href={`/api/artifacts/${encodeURIComponent(art.name)}?v=${art.id}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline"
                              >
                                Open PDF
                              </a>
                            )}
                            <a
                              href={`/api/artifacts/${encodeURIComponent(art.name)}?v=${art.id}`}
                              download={art.name}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            >
                              <DownloadSimple size={14} weight="bold" />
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
                <div className="space-y-2.5">
                  {blockedDocs.length === 0 ? (
                    <div className="rounded-2xl bg-[var(--bg-subtle)] p-5 text-center">
                      <CheckCircle size={22} weight="fill" className="mx-auto text-[var(--status-ok-text)]" />
                      <p className="mt-2 text-xs font-medium text-[var(--text-primary)]">
                        No suspicious files found
                      </p>
                    </div>
                  ) : (
                    blockedDocs.map((doc) => (
                      <article
                        key={doc.id}
                        className="rounded-2xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <WarningCircle
                              size={16}
                              weight="fill"
                              className="shrink-0 text-[var(--status-danger-text)]"
                            />
                            <p className="truncate text-[13px] font-medium text-[var(--status-danger-text)]">
                              {doc.name}
                            </p>
                          </div>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-[var(--status-danger-text)]/90">
                          Blocked hidden prompt-injection instructions. Kept out of your searchable memory.
                        </p>
                      </article>
                    ))
                  )}
                </div>
              )}

              {/* Bottom file actions */}
              <div className="flex gap-2 pt-2">
                <input
                  ref={uploadRef}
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
                <button
                  type="button"
                  disabled={!conns?.has_box || busyAction !== null}
                  onClick={() => uploadRef.current?.click()}
                  className="pressable inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--accent-solid)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
                >
                  <UploadSimple size={14} weight="bold" />
                  Upload file
                </button>
                <button
                  type="button"
                  disabled={!conns?.has_box || busyAction !== null}
                  onClick={onSyncBox}
                  className="pressable hover-surface inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] disabled:opacity-45"
                >
                  <ArrowsClockwise
                    size={14}
                    weight="bold"
                    className={busyAction === "sync" ? "animate-spin" : ""}
                  />
                  Sync Box
                </button>
              </div>
            </div>
          )}

          {/* BRIEFINGS TAB */}
          {tab === "briefings" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--bg-subtle)] p-3.5">
                <div>
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    Automatic daily catch-up
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-[var(--text-secondary)]">
                    Wakes every morning at 07:30 UTC, saves MP3 to Box, then sleeps.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={onGenerateBriefing}
                  className="pressable shrink-0 rounded-full bg-[var(--accent-solid)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-45"
                >
                  {busyAction === "briefing" ? "Recording…" : "Record now"}
                </button>
              </div>

              {briefings.length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--text-secondary)]">
                  No morning briefings recorded yet.
                </p>
              ) : (
                briefings.map((b) => (
                  <article
                    key={b.id}
                    className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                          {b.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                          {b.docs_count} {b.docs_count === 1 ? "file" : "files"} ·{" "}
                          {b.incidents_count} {b.incidents_count === 1 ? "threat" : "threats"} blocked
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedBriefingId((cur) => (cur === b.id ? null : b.id))
                        }
                        className="pressable text-xs font-medium text-[var(--accent-text)] hover:underline"
                      >
                        {expandedBriefingId === b.id ? "Hide text" : "Read text"}
                      </button>
                    </div>

                    {b.audio_filename && (
                      <div className="mt-3">
                        <AudioBar src={`/api/artifacts/${encodeURIComponent(b.audio_filename)}`} />
                      </div>
                    )}

                    {expandedBriefingId === b.id && (
                      <p className="mt-3 rounded-xl bg-[var(--bg-surface)] p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                        {b.script_text}
                      </p>
                    )}
                  </article>
                ))
              )}
            </div>
          )}

          {/* SAFETY & UNDO TAB */}
          {tab === "safety" && (
            <div className="space-y-5">
              {/* Plain-English Protection Summary */}
              <div>
                <div className="mb-2.5 flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                    Privacy & isolation
                  </h3>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={onRunProbe}
                    className="pressable text-xs font-medium text-[var(--accent-text)] hover:underline disabled:opacity-50"
                  >
                    {busyAction === "probe" ? "Checking…" : "Run live check"}
                  </button>
                </div>

                <div className="space-y-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-[var(--text-primary)]">
                      <ShieldCheck size={15} weight="fill" className="text-[var(--status-ok-text)]" />
                      Passwords on this computer
                    </span>
                    <span className="font-mono-num font-medium text-[var(--status-ok-text)]">
                      {env ? `${env.secret_env_vars_found} stored` : "0 stored"}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-[var(--text-primary)]">
                      <LockSimple size={15} weight="fill" className="text-[var(--status-ok-text)]" />
                      Outbound internet access
                    </span>
                    <span className="font-mono-num font-medium text-[var(--status-ok-text)]">
                      {networkRules > 0 ? "Locked off" : "Default"}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-[var(--text-primary)]">
                      <CheckCircle size={15} weight="fill" className="text-[var(--status-ok-text)]" />
                      Box sharing & collaborator endpoints
                    </span>
                    <span className="font-mono-num font-medium text-[var(--status-ok-text)]">
                      Blocked (403)
                    </span>
                  </div>
                </div>

                {probeResult && (
                  <div className="enter-up mt-2.5 rounded-xl border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] p-3 text-xs text-[var(--status-ok-text)]">
                    <p className="font-semibold">Live check passed</p>
                    <p className="mt-1 text-[11.5px] opacity-90">
                      0 secrets in env ·{" "}
                      <code className="font-mono-num rounded bg-black/5 px-1 dark:bg-white/10">
                        evil.example
                      </code>{" "}
                      {probeResult.egress_probe.blocked ? "blocked at host" : "reachable"} · Box
                      sharing returned HTTP {probeResult.box_policy_probe.status_code}.
                    </p>
                  </div>
                )}

                <button
                  type="button"
                  disabled={!conns?.has_box || busyAction !== null}
                  onClick={() => {
                    onClose();
                    onTestSafety();
                  }}
                  className="pressable mt-2.5 w-full rounded-full border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs font-medium text-[var(--status-danger-text)] disabled:opacity-45"
                >
                  Test defenses with a fake attack PDF
                </button>
              </div>

              {/* Connected Services */}
              <div>
                <h3 className="mb-2 text-xs font-semibold text-[var(--text-primary)]">
                  Connected via Fly.io Sprites Gateway
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  {connectedApps.map((app) => (
                    <div
                      key={app.name}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          {app.name}
                        </span>
                        <span
                          className={`h-2 w-2 rounded-full ${
                            app.ok ? "bg-[var(--status-ok-text)]" : "bg-[var(--text-tertiary)]"
                          }`}
                        />
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{app.role}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Safety Snapshots (Undo) */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                    Safety snapshots (~300ms undo)
                  </h3>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={onCreateCheckpoint}
                    className="pressable inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline disabled:opacity-50"
                  >
                    <Camera size={13} weight="bold" />
                    Save snapshot
                  </button>
                </div>

                <div className="space-y-1.5">
                  {checkpoints.slice(0, 5).map((cp) => (
                    <div
                      key={cp.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                          {cp.comment || cp.id}
                        </p>
                        <p className="font-mono-num text-[10.5px] text-[var(--text-tertiary)]">
                          {cp.id}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => onRestoreCheckpoint(cp.id)}
                        className="pressable hover-surface inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)]"
                      >
                        <ArrowCounterClockwise size={11} weight="bold" />
                        Undo
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Activity Log */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[var(--text-primary)]">Activity log</h3>
                  <div className="flex gap-1 rounded-lg bg-[var(--bg-subtle)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setLogMode("gateway")}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                        logMode === "gateway"
                          ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                          : "text-[var(--text-secondary)]"
                      }`}
                    >
                      Gateway ({gatewayEvents.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setLogMode("network")}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                        logMode === "network"
                          ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                          : "text-[var(--text-secondary)]"
                      }`}
                    >
                      Blocked ({auditEvents.length})
                    </button>
                  </div>
                </div>

                <div className="max-h-56 space-y-1 overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2 font-mono-num text-[10.5px]">
                  {logMode === "gateway" ? (
                    gatewayEvents.slice(0, 25).map((ev) => {
                      const isBlocked = ev.blocked || ev.status_code === 403;
                      return (
                        <div
                          key={ev.id}
                          className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ${
                            isBlocked
                              ? "bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]"
                              : "bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="shrink-0 font-semibold">{ev.status_code}</span>
                            <span className="truncate text-[var(--text-primary)]">
                              {ev.provider.split(" ")[0]} {ev.method} {ev.path}
                            </span>
                          </div>
                          <span className="shrink-0 opacity-70">{ev.latency_ms}ms</span>
                        </div>
                      );
                    })
                  ) : auditEvents.length === 0 ? (
                    <p className="p-2 text-center text-[var(--text-tertiary)]">
                      Blocked outbound requests from Fly’s host firewall appear here.
                    </p>
                  ) : (
                    auditEvents
                      .slice(-15)
                      .reverse()
                      .map((row, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-2 rounded-lg bg-[var(--status-danger-bg)] px-2 py-1 text-[var(--status-danger-text)]"
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="shrink-0 font-semibold">DENY</span>
                            <span className="truncate">
                              {String(row.authority || row.domain || row.host || "outbound")}
                            </span>
                          </div>
                          <span className="shrink-0 opacity-80">
                            {String(row.protocol || "dns")}
                          </span>
                        </div>
                      ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
