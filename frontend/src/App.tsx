import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowsOutSimple,
  Briefcase,
  CaretRight,
  DownloadSimple,
  FolderSimple,
  Headphones,
  LockSimple,
  Moon,
  NotePencil,
  Sun,
  X,
} from "@phosphor-icons/react";
import { api } from "./api";
import { AudioBar } from "./components/AudioBar";
import { Composer } from "./components/Composer";
import { MarkdownText } from "./components/MarkdownText";
import { PixelLoader } from "./components/PixelLoader";
import { SafetyCard } from "./components/SafetyCard";
import { ToolTrace } from "./components/ToolTrace";
import { WorkspaceDrawer, type DrawerTab } from "./components/WorkspaceDrawer";
import type {
  ArtifactItem,
  BriefingItem,
  ChatMessage,
  GatewayEvent,
  SecurityIncident,
  SecurityProbeResult,
  SystemStatus,
  VaultDocument,
} from "./types";

const SUGGESTED_ACTIONS = [
  {
    label: "Total my Q4 spending & chart it",
    prompt:
      "Total my Q4 receipts, build a clean spending bar chart PNG and CSV spreadsheet, and save both to Box.",
  },
  {
    label: "Check my lease for hidden traps",
    prompt: "Check my lease document — are there any auto-renewal traps or deadlines I need to act on?",
  },
  {
    label: "Summarize everything in my Box",
    prompt: "Give me a quick overview of all the verified files in my Box right now.",
  },
  {
    label: "Verify my workspace privacy",
    prompt: "Check whether any passwords exist on this computer and verify my Box & internet locks.",
  },
];

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem("briefcase-theme") === "dark";
    } catch {
      return false;
    }
  });

  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [documents, setDocuments] = useState<VaultDocument[]>([]);
  const [incidents, setIncidents] = useState<SecurityIncident[]>([]);
  const [gatewayEvents, setGatewayEvents] = useState<GatewayEvent[]>([]);
  const [artifacts, setArtifacts] = useState<ArtifactItem[]>([]);
  const [briefings, setBriefings] = useState<BriefingItem[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [probeResult, setProbeResult] = useState<SecurityProbeResult | null>(null);

  const [input, setInput] = useState("");
  const [speakReplies, setSpeakReplies] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [liveStage, setLiveStage] = useState<string>("");
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("files");
  const [lightbox, setLightbox] = useState<{ url: string; title: string } | null>(null);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Apply light/dark theme cleanly with transitions disabled during toggle (interfaces.dev)
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("no-transitions");
    root.classList.toggle("dark", darkMode);
    try {
      localStorage.setItem("briefcase-theme", darkMode ? "dark" : "light");
    } catch {}
    const id = window.setTimeout(() => root.classList.remove("no-transitions"), 30);
    return () => window.clearTimeout(id);
  }, [darkMode]);

  const refreshAll = useCallback(async () => {
    try {
      const [st, docs, incs, gws, arts, brs, ch] = await Promise.all([
        api.getStatus(),
        api.getDocuments(),
        api.getIncidents(),
        api.getGatewayEvents(),
        api.getArtifacts(),
        api.getBriefings(),
        api.getChat(),
      ]);
      setStatus(st);
      setDocuments(docs.documents);
      setIncidents(incs.incidents);
      setGatewayEvents(gws.events);
      setArtifacts(arts.artifacts);
      setBriefings(brs.briefings);
      setMessages(ch.messages);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : "Could not reach Briefcase");
    }
  }, []);

  useEffect(() => {
    void refreshAll();
    const es = new EventSource("/api/events");
    es.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data);
        if (parsed.type === "gateway_event" && parsed.data) {
          setGatewayEvents((prev) => [parsed.data as GatewayEvent, ...prev.slice(0, 79)]);
        } else if (parsed.type === "agent_step" && parsed.data?.message) {
          setLiveStage(String(parsed.data.message));
        } else if (
          parsed.type === "security_incident" ||
          parsed.type === "sync_complete" ||
          parsed.type === "briefing_created" ||
          parsed.type === "checkpoint_created"
        ) {
          setLiveStage("");
          void refreshAll();
        }
      } catch {
        // ignore heartbeat
      }
    };
    return () => es.close();
  }, [refreshAll]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, liveStage]);

  useEffect(() => {
    if (!recording) {
      setRecordingSec(0);
      return;
    }
    const id = window.setInterval(() => setRecordingSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [recording]);

  const openDrawer = (tab: DrawerTab) => {
    setDrawerTab(tab);
    setDrawerOpen(true);
  };

  const runAction = async (key: string, stageLabel: string, fn: () => Promise<void>) => {
    setErrorNotice(null);
    setBusyAction(key);
    setLiveStage(stageLabel);
    try {
      await fn();
      await refreshAll();
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
      setLiveStage("");
    }
  };

  const handleSendText = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || busyAction) return;
    setInput("");
    await runAction("chat", "Thinking through your files…", async () => {
      const res = await api.sendChat(text, speakReplies);
      if (res.message.audio_filename) {
        const audio = new Audio(`/api/artifacts/${encodeURIComponent(res.message.audio_filename)}`);
        audio.play().catch(() => {});
      }
    });
  };

  const toggleRecording = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    setErrorNotice(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        void runAction("voice", "Transcribing your voice…", async () => {
          const res = await api.sendVoice(blob);
          if (res.message?.audio_filename) {
            const audio = new Audio(
              `/api/artifacts/${encodeURIComponent(res.message.audio_filename)}`
            );
            audio.play().catch(() => {});
          }
        });
      };
      mediaRecorderRef.current = mr;
      mr.start();
      setRecording(true);
    } catch {
      setErrorNotice("Microphone access was denied.");
    }
  };

  const conns = status?.connectors;
  const verifiedCount = documents.filter((d) => d.trust_status === "verified").length;
  const latestBriefing = briefings[0] ?? null;
  const hasConversation = messages.length > 0 || busyAction !== null;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Ultra-Minimal 56px Top Bar (Muse + Grok) */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 px-4 sm:px-6">
        {/* Left: Briefcase wordmark + New chat */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (messages.length > 0 && !busyAction) {
                void runAction("clear", "Starting fresh…", async () => {
                  await api.clearChat();
                });
              }
            }}
            className="pressable flex items-center gap-2 rounded-full py-1 pr-2"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--accent-solid)] text-white shadow-xs">
              <Briefcase size={15} weight="fill" />
            </span>
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              Briefcase
            </span>
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runAction("clear", "Starting fresh…", async () => {
                  await api.clearChat();
                })
              }
              aria-label="New chat"
              title="New chat"
              className="pressable hover-surface inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <NotePencil size={14} weight="bold" />
              <span className="hidden sm:inline">New</span>
            </button>
          )}
        </div>

        {/* Center: Muse-style Living Status Pill (click opens Safety & Activity) */}
        <button
          type="button"
          onClick={() => openDrawer("safety")}
          className="pressable hover-surface hidden items-center gap-2 rounded-full bg-[var(--bg-subtle)] px-3.5 py-1.5 text-xs sm:inline-flex"
          style={{ boxShadow: "var(--shadow-pill)" }}
        >
          <LockSimple size={13} weight="fill" className="text-[var(--status-ok-text)]" />
          <span className={liveStage ? "shimmer-text font-medium" : "font-medium text-[var(--text-primary)]"}>
            {liveStage || "Private & locked"}
          </span>
          {!liveStage && (
            <span className="text-[var(--text-tertiary)]">
              · {verifiedCount} {verifiedCount === 1 ? "file" : "files"}
            </span>
          )}
        </button>

        {/* Right: Files trigger + Theme toggle */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => openDrawer("files")}
            className="pressable hover-surface inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 text-xs font-medium text-[var(--text-primary)]"
          >
            <FolderSimple size={14} weight="duotone" className="text-[var(--accent-solid)]" />
            <span>Files</span>
            <span className="font-mono-num text-[11px] text-[var(--text-tertiary)]">
              {verifiedCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
            className="pressable hover-surface flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {darkMode ? <Sun size={15} weight="bold" /> : <Moon size={15} weight="bold" />}
          </button>
        </div>
      </header>

      {/* Inline error bar (only if something fails) */}
      {errorNotice && (
        <div className="mx-auto mt-1 flex w-full max-w-[680px] items-center justify-between rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2 text-xs text-[var(--status-danger-text)]">
          <span>{errorNotice}</span>
          <button type="button" onClick={() => setErrorNotice(null)} className="pressable p-0.5">
            <X size={14} weight="bold" />
          </button>
        </div>
      )}

      {/* MAIN SINGLE-CANVAS WORKSPACE */}
      {!hasConversation ? (
        /* HERO / EMPTY STATE (Muse + Grok centered clarity) */
        <main className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 pb-10 pt-4">
          <div className="flex w-full max-w-[680px] flex-col items-center">
            {/* Tactile Briefcase Emblem */}
            <div
              className="mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-solid)]"
              style={{ boxShadow: "0 0 0 8px var(--accent-glow)" }}
            >
              <Briefcase size={26} weight="fill" />
            </div>

            <h1 className="text-balance text-center text-[32px] font-semibold leading-[1.12] tracking-[-0.035em] text-[var(--text-primary)] sm:text-[42px]">
              Your private AI for your files.
            </h1>

            <p className="text-pretty mt-3 max-w-[46ch] text-center text-[15px] leading-relaxed text-[var(--text-secondary)]">
              Drop receipts, contracts, or voice notes into Box. Ask Briefcase anything by voice or
              text — it does the math, catches sketchy attachments, and briefs you every morning.
            </p>

            {/* Compact Today's Morning Briefing Card (1-tap play right from home) */}
            {latestBriefing && (
              <div className="enter-up mt-6 w-full max-w-[540px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
                <div className="mb-2 flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2">
                    <Headphones size={15} weight="duotone" className="text-[var(--accent-solid)]" />
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      Today’s morning briefing
                    </span>
                    <span className="text-[11px] text-[var(--text-tertiary)]">
                      · {latestBriefing.docs_count}{" "}
                      {latestBriefing.docs_count === 1 ? "file" : "files"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openDrawer("briefings")}
                    className="pressable inline-flex items-center gap-0.5 text-[11.5px] font-medium text-[var(--accent-text)] hover:underline"
                  >
                    All briefings
                    <CaretRight size={11} weight="bold" />
                  </button>
                </div>
                {latestBriefing.audio_filename && (
                  <AudioBar
                    src={`/api/artifacts/${encodeURIComponent(latestBriefing.audio_filename)}`}
                    compact
                  />
                )}
              </div>
            )}

            {/* Floating Hero Composer */}
            <div className="mt-6 w-full">
              <Composer
                value={input}
                onChange={setInput}
                onSend={() => void handleSendText()}
                busy={busyAction !== null}
                recording={recording}
                recordingSec={recordingSec}
                onToggleRecording={() => void toggleRecording()}
                speakReplies={speakReplies}
                onToggleSpeak={() => setSpeakReplies((v) => !v)}
                hasDeepgram={!!conns?.has_deepgram}
                hasBox={!!conns?.has_box}
                documents={documents}
                onUploadFile={(file) =>
                  void runAction("upload", `Uploading ${file.name} to Box…`, async () => {
                    await api.uploadToBox(file);
                    await api.syncInbox();
                  })
                }
                onSyncBox={() =>
                  void runAction("sync", "Checking Box for new files…", async () => {
                    await api.syncInbox();
                  })
                }
                onGenerateBriefing={() =>
                  void runAction("briefing", "Recording today’s morning briefing…", async () => {
                    await api.generateBriefing();
                  })
                }
                onSeedSample={() =>
                  void runAction("seed", "Adding sample Q4 receipts & lease to Box…", async () => {
                    await api.seedCleanDemo();
                  })
                }
                onTestSafety={() =>
                  void runAction(
                    "poison",
                    "Testing safety against a fake attack PDF…",
                    async () => {
                      await api.dropPoisonedDemo();
                    }
                  )
                }
              />
            </div>

            {/* 4 Clean Rounded Action Pills (@Monisburst slot-pill rhythm) */}
            <div className="mt-5 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
              {SUGGESTED_ACTIONS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleSendText(item.prompt)}
                  className="pressable hover-surface flex items-center justify-between rounded-2xl bg-[var(--bg-surface)] px-4 py-3 text-left text-[13.5px] font-medium text-[var(--text-primary)]"
                  style={{ boxShadow: "var(--shadow-pill)" }}
                >
                  <span>{item.label}</span>
                  <CaretRight size={14} weight="bold" className="shrink-0 text-[var(--text-tertiary)]" />
                </button>
              ))}
            </div>
          </div>
        </main>
      ) : (
        /* ACTIVE CONVERSATION THREAD (Single centered calm column) */
        <>
          <main className="flex-1 overflow-y-auto px-4 pt-4 pb-6">
            <div className="mx-auto w-full max-w-[720px] space-y-6">
              {messages.map((m) => {
                if (m.role === "incident") {
                  let inc: SecurityIncident | null = null;
                  try {
                    inc = JSON.parse(m.content) as SecurityIncident;
                  } catch {
                    inc = null;
                  }
                  if (!inc) return null;
                  return (
                    <div key={m.id} className="flex justify-start">
                      <SafetyCard
                        incident={inc}
                        busy={busyAction !== null}
                        onInspectSafety={() => openDrawer("safety")}
                        onRestoreCheckpoint={(id) =>
                          void runAction("restore", `Restoring snapshot ${id}…`, async () => {
                            await api.restoreCheckpoint(id);
                          })
                        }
                      />
                    </div>
                  );
                }

                if (m.role === "user") {
                  return (
                    <div key={m.id} className="enter-up flex justify-end">
                      <div className="max-w-[82%] rounded-[20px] bg-[var(--bg-user-bubble)] px-4 py-2.5 text-[15px] leading-relaxed text-[var(--text-primary)]">
                        {m.content}
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={m.id} className="enter-up flex items-start gap-3">
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-solid)]">
                      <Briefcase size={14} weight="fill" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <ToolTrace tools={m.tools} />
                      <MarkdownText content={m.content} />

                      {/* Inline Artifacts (charts + CSVs) */}
                      {m.artifacts && m.artifacts.length > 0 && (
                        <div className="mt-3.5 space-y-3">
                          {m.artifacts.map((art) =>
                            art.kind === "chart" ? (
                              <div
                                key={art.id}
                                className="max-w-[540px] overflow-hidden rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                                style={{ boxShadow: "var(--shadow-pill)" }}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLightbox({
                                      url: `/api/artifacts/${encodeURIComponent(art.name)}?v=${art.id}`,
                                      title: art.name,
                                    })
                                  }
                                  className="pressable block w-full bg-[var(--bg-subtle)] p-2"
                                >
                                  <img
                                    src={`/api/artifacts/${encodeURIComponent(art.name)}?v=${art.id}`}
                                    alt={art.name}
                                    className="framed-media max-h-72 w-full rounded-xl object-contain"
                                  />
                                </button>
                                <div className="flex items-center justify-between px-3.5 py-2 text-xs">
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono-num text-[11.5px] font-medium text-[var(--text-primary)]">
                                      {art.name}
                                    </span>
                                    {art.box_file_id && (
                                      <span className="rounded-full bg-[var(--status-ok-bg)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--status-ok-text)]">
                                        Saved in Box
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLightbox({
                                        url: `/api/artifacts/${encodeURIComponent(art.name)}?v=${art.id}`,
                                        title: art.name,
                                      })
                                    }
                                    className="pressable inline-flex items-center gap-1 text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                  >
                                    <ArrowsOutSimple size={13} weight="bold" />
                                    Expand
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <a
                                key={art.id}
                                href={`/api/artifacts/${encodeURIComponent(art.name)}`}
                                download={art.name}
                                className="pressable hover-surface inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)]"
                              >
                                <DownloadSimple size={14} weight="bold" className="text-[var(--accent-solid)]" />
                                <span className="font-mono-num text-[11.5px]">{art.name}</span>
                                {art.box_file_id && (
                                  <span className="text-[11px] text-[var(--status-ok-text)]">
                                    · Saved in Box
                                  </span>
                                )}
                              </a>
                            )
                          )}
                        </div>
                      )}

                      {/* Spoken Deepgram reply */}
                      {m.audio_filename && (
                        <div className="mt-3 max-w-[340px]">
                          <AudioBar
                            src={`/api/artifacts/${encodeURIComponent(m.audio_filename)}`}
                            label="Voice reply"
                            compact
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* 4x4 Pixel Loader + Shimmer Status */}
              {busyAction && (
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-solid)]">
                    <Briefcase size={14} weight="fill" />
                  </div>
                  <PixelLoader label={liveStage || "Working on your request…"} />
                </div>
              )}

              <div ref={chatEndRef} />
            </div>
          </main>

          {/* Pinned Floating Bottom Composer */}
          <div className="shrink-0 bg-[var(--bg-canvas)] px-4 pb-3 pt-2">
            <div className="mx-auto w-full max-w-[720px]">
              <Composer
                value={input}
                onChange={setInput}
                onSend={() => void handleSendText()}
                busy={busyAction !== null}
                recording={recording}
                recordingSec={recordingSec}
                onToggleRecording={() => void toggleRecording()}
                speakReplies={speakReplies}
                onToggleSpeak={() => setSpeakReplies((v) => !v)}
                hasDeepgram={!!conns?.has_deepgram}
                hasBox={!!conns?.has_box}
                documents={documents}
                onUploadFile={(file) =>
                  void runAction("upload", `Uploading ${file.name} to Box…`, async () => {
                    await api.uploadToBox(file);
                    await api.syncInbox();
                  })
                }
                onSyncBox={() =>
                  void runAction("sync", "Checking Box for new files…", async () => {
                    await api.syncInbox();
                  })
                }
                onGenerateBriefing={() =>
                  void runAction("briefing", "Recording today’s morning briefing…", async () => {
                    await api.generateBriefing();
                  })
                }
                onSeedSample={() =>
                  void runAction("seed", "Adding sample Q4 receipts & lease to Box…", async () => {
                    await api.seedCleanDemo();
                  })
                }
                onTestSafety={() =>
                  void runAction(
                    "poison",
                    "Testing safety against a fake attack PDF…",
                    async () => {
                      await api.dropPoisonedDemo();
                    }
                  )
                }
              />
            </div>
          </div>
        </>
      )}

      {/* Muse-Style Floating Slide-Over Workspace Drawer */}
      <WorkspaceDrawer
        open={drawerOpen}
        tab={drawerTab}
        onTabChange={setDrawerTab}
        onClose={() => setDrawerOpen(false)}
        status={status}
        documents={documents}
        artifacts={artifacts}
        briefings={briefings}
        incidents={incidents}
        gatewayEvents={gatewayEvents}
        probeResult={probeResult}
        busyAction={busyAction}
        onUploadFile={(file) =>
          void runAction("upload", `Uploading ${file.name} to Box…`, async () => {
            await api.uploadToBox(file);
            await api.syncInbox();
          })
        }
        onSyncBox={() =>
          void runAction("sync", "Checking Box for new files…", async () => {
            await api.syncInbox();
          })
        }
        onGenerateBriefing={() =>
          void runAction("briefing", "Recording today’s morning briefing…", async () => {
            await api.generateBriefing();
          })
        }
        onRunProbe={() =>
          void runAction("probe", "Running live privacy check…", async () => {
            const res = await api.runSecurityProbe();
            setProbeResult(res);
          })
        }
        onCreateCheckpoint={() =>
          void runAction("checkpoint", "Saving safety snapshot…", async () => {
            await api.createCheckpoint(`snapshot-${new Date().toISOString().slice(11, 19)}`);
          })
        }
        onRestoreCheckpoint={(id) =>
          void runAction("restore", `Restoring snapshot ${id}…`, async () => {
            await api.restoreCheckpoint(id);
          })
        }
        onTestSafety={() =>
          void runAction("poison", "Testing safety against a fake attack PDF…", async () => {
            await api.dropPoisonedDemo();
          })
        }
        onInspectImage={(url, title) => setLightbox({ url, title })}
      />

      {/* Fullscreen Chart Lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-backdrop)] p-4 backdrop-blur-xs"
          onClick={() => setLightbox(null)}
        >
          <div
            className="enter-up max-h-[90vh] max-w-4xl overflow-hidden rounded-[22px] bg-[var(--bg-surface)] p-3"
            style={{ boxShadow: "var(--shadow-drawer)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="font-mono-num text-xs font-medium text-[var(--text-primary)]">
                {lightbox.title}
              </span>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                aria-label="Close preview"
                className="pressable hover-surface rounded-full p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X size={16} weight="bold" />
              </button>
            </div>
            <img
              src={lightbox.url}
              alt={lightbox.title}
              className="framed-media max-h-[80vh] w-auto rounded-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
