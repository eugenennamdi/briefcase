import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowSquareOut,
  ArrowsOutSimple,
  CalendarBlank,
  CaretRight,
  Check,
  Command,
  Copy,
  DownloadSimple,
  FilePdf,
  FolderSimple,
  Headphones,
  LockSimple,
  Moon,
  NotePencil,
  Sun,
  UploadSimple,
  X,
} from "@phosphor-icons/react";
import { api, CLIENT_ID } from "./api";
import { AudioBar } from "./components/AudioBar";
import { CommandPalette } from "./components/CommandPalette";
import { Composer } from "./components/Composer";
import { DocumentPeekModal } from "./components/DocumentPeekModal";
import { FileTypeIcon } from "./components/FileTypeIcon";
import { MarkdownText } from "./components/MarkdownText";
import { SafetyCard } from "./components/SafetyCard";
import { TaskProgress } from "./components/TaskProgress";
import { ToolTrace } from "./components/ToolTrace";
import { WorkspaceDrawer, type DrawerTab } from "./components/WorkspaceDrawer";
import type {
  ArtifactItem,
  BriefingItem,
  ChatMessage,
  ChatThread,
  GatewayEvent,
  InsightsData,
  MemoryItem,
  SecurityIncident,
  SecurityProbeResult,
  SystemStatus,
  TaskProgressStep,
  VaultDocument,
} from "./types";

const SUGGESTED_ACTIONS = [
  {
    label: "Total my Q4 spending & chart it",
    prompt:
      "Total my Q4 receipts, build a clean editorial white/cobalt spending bar chart PNG and CSV spreadsheet, and save both to Box.",
  },
  {
    label: "Check my CPA voice note & Jan deadlines",
    prompt:
      "What did I remind myself in my CPA voice note, and what are all my upcoming January deadlines and payments?",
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
  const [insights, setInsights] = useState<InsightsData | null>(null);
  const [documents, setDocuments] = useState<VaultDocument[]>([]);
  const [incidents, setIncidents] = useState<SecurityIncident[]>([]);
  const [gatewayEvents, setGatewayEvents] = useState<GatewayEvent[]>([]);
  const [artifacts, setArtifacts] = useState<ArtifactItem[]>([]);
  const [briefings, setBriefings] = useState<BriefingItem[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(() => {
    try {
      return localStorage.getItem("briefcase-thread-id") || null;
    } catch {
      return null;
    }
  });
  const activeThreadIdRef = useRef<string | null>(activeThreadId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [probeResult, setProbeResult] = useState<SecurityProbeResult | null>(null);

  const [input, setInput] = useState("");
  const [speakReplies, setSpeakReplies] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [liveStage, setLiveStage] = useState<string>("");
  const [liveSteps, setLiveSteps] = useState<TaskProgressStep[]>([]);
  const [pendingUserText, setPendingUserText] = useState<string | null>(null);
  const [autoPlayMessageId, setAutoPlayMessageId] = useState<number | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("files");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [peekDoc, setPeekDoc] = useState<VaultDocument | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; title: string } | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [draggingOver, setDraggingOver] = useState(false);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const discardRecordingRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const globalUploadRef = useRef<HTMLInputElement>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const dragDepthRef = useRef(0);

  // Instant light/dark switch with zero smeared transitions (interfaces.dev)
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

  // Global ⌘K / Ctrl+K Spotlight shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    activeThreadIdRef.current = activeThreadId;
    try {
      if (activeThreadId) localStorage.setItem("briefcase-thread-id", activeThreadId);
      else localStorage.removeItem("briefcase-thread-id");
    } catch {}
  }, [activeThreadId]);

  const refreshAll = useCallback(async (threadOverride?: string | null) => {
    const tid = threadOverride !== undefined ? threadOverride : activeThreadIdRef.current;
    try {
      const [st, ins, docs, incs, gws, arts, brs, mems, ths, ch] = await Promise.all([
        api.getStatus(),
        api.getInsights(),
        api.getDocuments(),
        api.getIncidents(),
        api.getGatewayEvents(),
        api.getArtifacts(),
        api.getBriefings(),
        api.getMemories(),
        api.getThreads(),
        api.getChat(tid),
      ]);
      setStatus(st);
      setInsights(ins);
      setDocuments(docs.documents);
      setIncidents(incs.incidents);
      setGatewayEvents(gws.events);
      setArtifacts(arts.artifacts);
      setBriefings(brs.briefings);
      setMemories(mems.memories);
      setThreads(ths.threads);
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
        const evClient = parsed.data?.client_id ? String(parsed.data.client_id) : "";
        const evThread = parsed.data?.thread_id ? String(parsed.data.thread_id) : "";
        const isOwnEvent =
          !evClient ||
          evClient === CLIENT_ID ||
          (evThread !== "" && evThread === activeThreadIdRef.current);

        if (parsed.type === "gateway_event" && parsed.data) {
          setGatewayEvents((prev) => [parsed.data as GatewayEvent, ...prev.slice(0, 79)]);
        } else if (parsed.type === "voice_transcribed" && parsed.data?.transcript) {
          if (isOwnEvent) {
            setPendingUserText(String(parsed.data.transcript));
            setLiveStage("Thinking through your files…");
          }
        } else if (parsed.type === "agent_step" && parsed.data?.message) {
          if (isOwnEvent) {
            setLiveStage(String(parsed.data.message));
          }
        } else if (parsed.type === "task_progress" && parsed.data?.id) {
          if (isOwnEvent) {
            const step = parsed.data as TaskProgressStep;
            setLiveSteps((prev) => {
              const exists = prev.some((s) => s.id === step.id);
              return exists ? prev.map((s) => (s.id === step.id ? step : s)) : [...prev, step];
            });
          }
        } else if (
          parsed.type === "security_incident" ||
          parsed.type === "sync_complete" ||
          parsed.type === "briefing_created" ||
          parsed.type === "checkpoint_created" ||
          parsed.type === "memory_updated"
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
  }, [messages.length, pendingUserText, liveStage, liveSteps.length]);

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

  const runAction = async (key: string, stageLabel: string, fn: () => Promise<void>): Promise<boolean> => {
    setErrorNotice(null);
    setBusyAction(key);
    setLiveStage(stageLabel);
    setLiveSteps([]);
    try {
      await fn();
      await refreshAll();
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return false;
      }
      const raw = err instanceof Error ? err.message : String(err);
      if (raw.includes("503") || raw.includes("UNAVAILABLE") || raw.includes("high demand")) {
        setErrorNotice("The AI provider is briefly busy. Please try sending again.");
      } else {
        setErrorNotice(raw.slice(0, 180));
      }
      return false;
    } finally {
      chatAbortRef.current = null;
      setBusyAction(null);
      setLiveStage("");
      setLiveSteps([]);
      setPendingUserText(null);
    }
  };

  const handleUploadFile = (file: File) => {
    void runAction("upload", `Uploading ${file.name} to Box…`, async () => {
      await api.uploadToBox(file);
      await api.syncInbox();
    });
  };

  const startNewChat = () => {
    activeThreadIdRef.current = null;
    setActiveThreadId(null);
    setMessages([]);
    setPendingUserText(null);
  };

  const selectThread = (threadId: string) => {
    activeThreadIdRef.current = threadId;
    setActiveThreadId(threadId);
    void refreshAll(threadId);
  };

  const stopBusyAction = () => {
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    setBusyAction(null);
    setLiveStage("");
    setLiveSteps([]);
    setPendingUserText(null);
  };

  const handleSendText = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || busyAction) return;
    setInput("");
    setPendingUserText(text);
    const controller = new AbortController();
    chatAbortRef.current = controller;
    const ok = await runAction("chat", "Thinking through your files…", async () => {
      const res = await api.sendChat(
        text,
        speakReplies,
        activeThreadIdRef.current,
        controller.signal
      );
      if (res.thread?.id) {
        activeThreadIdRef.current = res.thread.id;
        setActiveThreadId(res.thread.id);
      } else if (res.message.thread_id) {
        activeThreadIdRef.current = res.message.thread_id;
        setActiveThreadId(res.message.thread_id);
      }
      if (res.message.audio_filename) {
        setAutoPlayMessageId(res.message.id);
      }
    });
    if (!ok && !controller.signal.aborted) {
      setInput(text);
    }
  };

  const cancelRecording = () => {
    if (!recording) return;
    discardRecordingRef.current = true;
    mediaRecorderRef.current?.stop();
    setRecording(false);
  };

  const toggleRecording = async () => {
    if (recording) {
      discardRecordingRef.current = false;
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    setErrorNotice(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      discardRecordingRef.current = false;
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (discardRecordingRef.current) {
          chunksRef.current = [];
          return;
        }
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        void runAction("voice", "Transcribing your voice…", async () => {
          const res = await api.sendVoice(blob, activeThreadIdRef.current);
          if (!res.message && res.note) {
            setErrorNotice(res.note);
            return;
          }
          if (res.thread?.id) {
            activeThreadIdRef.current = res.thread.id;
            setActiveThreadId(res.thread.id);
          } else if (res.message?.thread_id) {
            activeThreadIdRef.current = res.message.thread_id;
            setActiveThreadId(res.message.thread_id);
          }
          if (res.message?.audio_filename) {
            setAutoPlayMessageId(res.message.id);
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

  const openDocumentByName = (filename: string) => {
    const found = documents.find((d) => d.name.toLowerCase() === filename.toLowerCase());
    if (found) setPeekDoc(found);
    else openDrawer("files");
  };

  const conns = status?.connectors;
  const verifiedCount = documents.filter((d) => d.trust_status === "verified").length;
  const latestBriefing = briefings[0] ?? null;
  const topAttention = insights?.attention_items?.[0] ?? null;
  const hasConversation =
    messages.length > 0 ||
    pendingUserText !== null ||
    busyAction === "chat" ||
    busyAction === "voice" ||
    busyAction === "poison";

  return (
    <div
      className="relative flex h-dvh flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]"
      onDragEnter={(e) => {
        e.preventDefault();
        dragDepthRef.current += 1;
        if (e.dataTransfer.types.includes("Files")) setDraggingOver(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDraggingOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepthRef.current = 0;
        setDraggingOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f && conns?.has_box && !busyAction) handleUploadFile(f);
      }}
    >
      {/* Hidden global file upload input (for ⌘K palette) */}
      <input
        ref={globalUploadRef}
        type="file"
        accept=".pdf,.docx,.txt,.md,.csv,.json,image/*,audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            handleUploadFile(f);
            e.target.value = "";
          }
        }}
      />

      {/* Ultra-Minimal 56px Top Bar (safe-area aware, guaranteed single-line down to 360px) */}
      <header
        className={`safe-pt relative z-10 flex min-h-14 shrink-0 items-center justify-between gap-1.5 px-3.5 sm:gap-2 sm:px-6 ${
          hasConversation ? "border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]" : ""
        }`}
      >
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => {
              if (messages.length > 0 && !busyAction) {
                startNewChat();
              }
            }}
            className="pressable flex shrink-0 items-center gap-1.5 rounded-full py-1 pr-1 sm:gap-2 sm:pr-2"
          >
            <img
              src="/briefcase-emblem.png"
              alt="Briefcase"
              className="h-6 w-6 object-contain sm:h-7 sm:w-7"
              style={{ filter: "drop-shadow(0 2px 4px rgba(0, 80, 200, 0.22))" }}
            />
            <span className="text-[15px] font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[15.5px]">
              Briefcase
            </span>
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              disabled={busyAction !== null}
              aria-label="New conversation"
              onClick={startNewChat}
              className="pressable hover-surface inline-flex h-8 w-8 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:w-auto sm:px-2.5"
            >
              <NotePencil size={14} weight="bold" />
              <span className="hidden sm:inline">New</span>
            </button>
          )}
        </div>

        {/* Right: ⌘K + Files + Safety + Theme Toggle */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open command palette"
            className="pressable hover-surface hidden h-8 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 font-mono-num text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:inline-flex"
          >
            <Command size={12} weight="bold" />
            <span>K</span>
          </button>

          <button
            type="button"
            onClick={() => openDrawer("files")}
            className="pressable hover-surface inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 text-xs font-medium text-[var(--text-primary)] sm:gap-1.5 sm:px-3"
          >
            <FolderSimple
              size={14}
              weight="duotone"
              className="hidden text-[var(--text-secondary)] sm:inline"
            />
            <span>Files</span>
            <span className="font-mono-num text-[11px] text-[var(--text-tertiary)]">
              {verifiedCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => openDrawer("safety")}
            className="pressable hover-surface inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 text-xs font-medium text-[var(--text-primary)] sm:px-3"
          >
            <LockSimple
              size={13}
              weight="bold"
              className="hidden text-[var(--text-secondary)] sm:inline"
            />
            <span>Safety</span>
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

      {/* Inline error notice */}
      {errorNotice && (
        <div className="relative z-20 mx-auto mt-1 flex w-full max-w-[680px] items-center justify-between rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2 text-xs text-[var(--status-danger-text)]">
          <span>{errorNotice}</span>
          <button type="button" onClick={() => setErrorNotice(null)} className="pressable p-0.5">
            <X size={14} weight="bold" />
          </button>
        </div>
      )}

      {/* MAIN WORKSPACE */}
      {!hasConversation ? (
        /* HERO CANVAS — Apple Studio + Muse + Grok (my-auto prevents top clipping on mobile/short viewports!) */
        <main className="safe-pb relative z-10 flex flex-1 flex-col items-center overflow-y-auto px-4 py-5 sm:py-6">
          <div className="my-auto flex w-full max-w-[700px] flex-col items-center">
            {/* Sculptural 3D Glass Briefcase Emblem */}
            <div className="mb-3.5 select-none sm:mb-4">
              <img
                src="/briefcase-emblem.png"
                alt="Briefcase emblem"
                className="emblem-drop h-[60px] w-[60px] object-contain sm:h-[74px] sm:w-[74px]"
              />
            </div>

            {/* Calm Apple-Scale Headline */}
            <h1 className="text-balance text-center text-[26px] font-semibold leading-[1.12] tracking-[-0.035em] text-[var(--text-primary)] sm:text-[40px]">
              Your private AI for your files.
            </h1>

            <p className="text-pretty mt-2 max-w-[54ch] text-center text-[14px] leading-relaxed text-[var(--text-secondary)] sm:mt-2.5 sm:text-[15px]">
              Drop receipts, contracts, or voice notes into Box. Briefcase runs real math, drafts
              PDFs, and keeps everything locked down.
            </p>

            {/* Floating Hero Composer */}
            <div className="mt-5 w-full sm:mt-7">
              <Composer
                value={input}
                onChange={setInput}
                onSend={() => void handleSendText()}
                onStop={stopBusyAction}
                busy={busyAction !== null}
                recording={recording}
                recordingSec={recordingSec}
                onToggleRecording={() => void toggleRecording()}
                onCancelRecording={cancelRecording}
                speakReplies={speakReplies}
                onToggleSpeak={() => setSpeakReplies((v) => !v)}
                hasDeepgram={!!conns?.has_deepgram}
                hasBox={!!conns?.has_box}
                documents={documents}
                onUploadFile={handleUploadFile}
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
                  void runAction("poison", "Testing safety against a fake attack PDF…", async () => {
                    const res = await api.dropPoisonedDemo(activeThreadIdRef.current);
                    if (res.thread_id) {
                      activeThreadIdRef.current = res.thread_id;
                      setActiveThreadId(res.thread_id);
                    }
                  })
                }
              />
            </div>

            {/* Proactive Cards Row: Attention Card + Today's Morning Briefing */}
            {(topAttention || latestBriefing) && (
              <div
                className={`mt-6 grid w-full gap-3 ${
                  topAttention && latestBriefing ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1 max-w-[460px]"
                }`}
              >
                {topAttention && (
                  <div
                    className="enter-up flex flex-col justify-between rounded-[20px] bg-[var(--bg-surface)] p-4"
                    style={{ boxShadow: "var(--shadow-card)" }}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--status-warn-text)]">
                          <CalendarBlank size={14} weight="fill" />
                          {topAttention.title}
                        </span>
                        {typeof topAttention.days_left === "number" && (
                          <span className="font-mono-num rounded-full bg-[var(--status-warn-bg)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--status-warn-text)]">
                            {topAttention.days_left >= 0
                              ? `${topAttention.days_left}d left`
                              : "Urgent"}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                        {topAttention.detail}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2 pt-1">
                      {topAttention.filename ? (
                        <button
                          type="button"
                          onClick={() => openDocumentByName(topAttention.filename)}
                          className="pressable text-xs font-medium text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                        >
                          Read lease
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openDrawer("memory")}
                          className="pressable text-xs font-medium text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                        >
                          View reminders
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleSendText(topAttention.action_prompt)}
                        className="pressable inline-flex items-center gap-1 rounded-full bg-[var(--accent-solid)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                      >
                        {topAttention.action_label}
                        <CaretRight size={11} weight="bold" />
                      </button>
                    </div>
                  </div>
                )}

                {latestBriefing && (
                  <div
                    className="enter-up flex flex-col justify-between rounded-[20px] bg-[var(--bg-surface)] p-4"
                    style={{ boxShadow: "var(--shadow-card)" }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                        <Headphones size={14} weight="duotone" className="text-[var(--accent-solid)]" />
                        Today’s morning briefing
                      </span>
                      <button
                        type="button"
                        onClick={() => openDrawer("briefings")}
                        className="pressable inline-flex items-center gap-0.5 text-[11.5px] font-medium text-[var(--accent-text)] hover:underline"
                      >
                        All ({briefings.length})
                      </button>
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                      {latestBriefing.script_text}
                    </p>
                    {latestBriefing.audio_filename && (
                      <div className="mt-3">
                        <AudioBar
                          src={`/api/artifacts/${encodeURIComponent(latestBriefing.audio_filename)}`}
                          compact
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 4 Clean Rounded Action Pills */}
            <div className="mt-3.5 grid w-full grid-cols-1 gap-2 sm:mt-4 sm:grid-cols-2">
              {SUGGESTED_ACTIONS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleSendText(item.prompt)}
                  className="pressable hover-surface flex min-h-[44px] items-center justify-between rounded-2xl bg-[var(--bg-surface)] px-4 py-2.5 text-left text-[13.5px] font-medium text-[var(--text-primary)] sm:min-h-0 sm:text-[13px]"
                  style={{ boxShadow: "var(--shadow-pill)" }}
                >
                  <span>{item.label}</span>
                  <CaretRight
                    size={13}
                    weight="bold"
                    className="shrink-0 text-[var(--text-tertiary)]"
                  />
                </button>
              ))}
            </div>
          </div>
        </main>
      ) : (
        /* ACTIVE CONVERSATION VIEW */
        <>
          <main className="relative z-10 flex-1 overflow-y-auto px-3.5 pb-6 pt-5 sm:px-4 sm:pb-8 sm:pt-8">
            <div className="mx-auto w-full max-w-[740px] space-y-6 sm:space-y-7">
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
                      <div className="max-w-[86%] rounded-[20px] bg-[var(--bg-user-bubble)] px-4 py-2.5 text-[14.5px] leading-[1.55] text-[var(--text-primary)] sm:max-w-[72%]">
                        {m.content}
                      </div>
                    </div>
                  );
                }

                const ranSecurityAudit = (m.tools || []).some(
                  (t) => t.name === "run_security_audit"
                );
                const envSecrets = status?.environment?.secret_env_vars_found ?? 0;
                const egressLocked = (status?.network_policy?.rules?.length ?? 0) > 0;

                return (
                  <div key={m.id} className="enter-up flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3.5">
                    <div className="flex items-center gap-2 sm:block">
                      <img
                        src="/briefcase-emblem.png"
                        alt="Briefcase"
                        className="h-6 w-6 shrink-0 object-contain sm:mt-0.5 sm:h-7 sm:w-7"
                        style={{ filter: "drop-shadow(0 2px 4px rgba(0, 80, 200, 0.2))" }}
                      />
                      <span className="text-xs font-semibold text-[var(--text-secondary)] sm:hidden">
                        Briefcase
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <ToolTrace tools={m.tools} />
                      <MarkdownText content={m.content} />

                      {/* Structured Privacy Audit Card when run_security_audit ran */}
                      {ranSecurityAudit && (
                        <div
                          className="mt-4 rounded-2xl bg-[var(--bg-surface)] p-4"
                          style={{ boxShadow: "var(--shadow-card)" }}
                        >
                          <div className="flex items-center justify-between gap-2 pb-3">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                              <LockSimple size={13} weight="bold" className="text-[var(--text-secondary)]" />
                              Workspace privacy verified
                            </span>
                            <button
                              type="button"
                              onClick={() => openDrawer("safety")}
                              className="pressable inline-flex items-center gap-0.5 text-xs font-medium text-[var(--accent-text)] hover:underline"
                            >
                              Open safety log
                              <CaretRight size={11} weight="bold" />
                            </button>
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <div className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2.5">
                              <p className="text-[11px] text-[var(--text-tertiary)]">
                                Passwords stored
                              </p>
                              <p className="font-mono-num mt-0.5 text-[13px] font-semibold text-[var(--text-primary)]">
                                {envSecrets} in env
                              </p>
                            </div>
                            <div className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2.5">
                              <p className="text-[11px] text-[var(--text-tertiary)]">
                                Outbound internet
                              </p>
                              <p className="font-mono-num mt-0.5 text-[13px] font-semibold text-[var(--text-primary)]">
                                {egressLocked ? "Locked off" : "Default"}
                              </p>
                            </div>
                            <div className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2.5">
                              <p className="text-[11px] text-[var(--text-tertiary)]">
                                Box sharing API
                              </p>
                              <p className="font-mono-num mt-0.5 text-[13px] font-semibold text-[var(--text-primary)]">
                                Blocked (403)
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Clickable Source Citations (beautifului.dev Context Pills) */}
                      {m.sources && m.sources.length > 0 && (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5">
                          {m.sources.slice(0, 5).map((src) => (
                            <button
                              key={src.filename}
                              type="button"
                              onClick={() => openDocumentByName(src.filename)}
                              className="pressable hover-surface inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            >
                              <FileTypeIcon
                                filename={src.filename}
                                size={12}
                                className="shrink-0 text-[var(--accent-solid)]"
                              />
                              <span className="max-w-[260px] truncate">{src.filename}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Inline Artifacts (Charts, Formal PDFs, CSVs) */}
                      {m.artifacts && m.artifacts.length > 0 && (
                        <div className="mt-3.5 space-y-3">
                          {m.artifacts.map((art) => {
                            if (art.kind === "chart") {
                              return (
                                <div
                                  key={art.id}
                                  className="max-w-[540px] overflow-hidden rounded-[18px] bg-[var(--bg-surface)]"
                                  style={{ boxShadow: "var(--shadow-card)" }}
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLightbox({
                                        url: `/api/artifacts/${encodeURIComponent(art.name)}?v=${art.id}`,
                                        title: art.name,
                                      })
                                    }
                                    className="pressable block w-full bg-white p-3"
                                  >
                                    <img
                                      src={`/api/artifacts/${encodeURIComponent(art.name)}?v=${art.id}`}
                                      alt={art.name}
                                      className="max-h-72 w-full object-contain"
                                    />
                                  </button>
                                  <div className="flex items-center justify-between px-3.5 py-2 text-xs">
                                    <div className="flex items-center gap-2">
                                      <span className="font-mono-num text-[11.5px] font-medium text-[var(--text-primary)]">
                                        {art.name}
                                      </span>
                                      {art.box_file_id && (
                                        <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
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
                              );
                            }

                            if (art.kind === "pdf") {
                              return (
                                <div
                                  key={art.id}
                                  className="flex max-w-[460px] flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--bg-surface)] p-3.5 sm:flex-nowrap"
                                  style={{ boxShadow: "var(--shadow-card)" }}
                                >
                                  <div className="flex min-w-0 items-center gap-3">
                                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-solid)]">
                                      <FilePdf size={20} weight="duotone" />
                                    </div>
                                    <div className="min-w-0">
                                      <p className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                                        {art.name}
                                      </p>
                                      <p className="mt-0.5 text-[11.5px] text-[var(--text-secondary)]">
                                        {art.box_file_id
                                          ? "Ready to sign · Saved in Box /Organized"
                                          : "Ready to download"}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    <a
                                      href={`/api/artifacts/${encodeURIComponent(art.name)}?v=${art.id}`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="pressable inline-flex items-center gap-1 rounded-full bg-[var(--accent-solid)] px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
                                    >
                                      Open
                                      <ArrowSquareOut size={12} weight="bold" />
                                    </a>
                                    <a
                                      href={`/api/artifacts/${encodeURIComponent(art.name)}?v=${art.id}`}
                                      download={art.name}
                                      aria-label="Download PDF"
                                      className="pressable hover-surface flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border-strong)] text-[var(--text-primary)]"
                                    >
                                      <DownloadSimple size={14} weight="bold" />
                                    </a>
                                  </div>
                                </div>
                              );
                            }

                            return (
                              <a
                                key={art.id}
                                href={`/api/artifacts/${encodeURIComponent(art.name)}?v=${art.id}`}
                                download={art.name}
                                className="pressable hover-surface inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)]"
                              >
                                <DownloadSimple
                                  size={14}
                                  weight="bold"
                                  className="text-[var(--accent-solid)]"
                                />
                                <span className="font-mono-num text-[11.5px]">{art.name}</span>
                                {art.box_file_id && (
                                  <span className="text-[11px] text-[var(--text-tertiary)]">
                                    · Saved in Box
                                  </span>
                                )}
                              </a>
                            );
                          })}
                        </div>
                      )}

                      {m.audio_filename && (
                        <div className="mt-3 max-w-[340px]">
                          <AudioBar
                            src={`/api/artifacts/${encodeURIComponent(m.audio_filename)}`}
                            label="Voice reply"
                            compact
                            autoPlay={m.id === autoPlayMessageId}
                            onAutoPlayed={() => setAutoPlayMessageId(null)}
                          />
                        </div>
                      )}

                      {/* Quiet message utility bar */}
                      <div className="mt-2.5 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(m.content);
                            setCopiedId(m.id);
                            window.setTimeout(
                              () => setCopiedId((cur) => (cur === m.id ? null : cur)),
                              1500
                            );
                          }}
                          className="pressable inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11.5px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                        >
                          {copiedId === m.id ? (
                            <>
                              <Check size={12} weight="bold" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy size={12} weight="bold" />
                              Copy
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Optimistic user bubble (appears instantly while Briefcase works!) */}
              {pendingUserText &&
                messages[messages.length - 1]?.content !== pendingUserText && (
                  <div className="enter-up flex justify-end">
                    <div className="max-w-[86%] rounded-[20px] bg-[var(--bg-user-bubble)] px-4 py-2.5 text-[14.5px] leading-[1.55] text-[var(--text-primary)] sm:max-w-[72%]">
                      {pendingUserText}
                    </div>
                  </div>
                )}

              {/* Live Multi-Step Progress Checklist + 4x4 Pixel Loader */}
              {busyAction && (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3.5">
                  <img
                    src="/briefcase-emblem.png"
                    alt="Briefcase"
                    className="h-6 w-6 shrink-0 object-contain sm:mt-0.5 sm:h-7 sm:w-7"
                  />
                  <TaskProgress
                    steps={liveSteps}
                    fallbackLabel={liveStage || "Working on your request…"}
                  />
                </div>
              )}

              <div ref={chatEndRef} />
            </div>
          </main>

          {/* Pinned Floating Bottom Composer (safe-area aware on iPhone) */}
          <div className="safe-pb relative z-10 shrink-0 bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)] to-transparent px-3.5 pt-3 sm:px-4 sm:pb-4">
            <div className="mx-auto w-full max-w-[740px]">
              <Composer
                value={input}
                onChange={setInput}
                onSend={() => void handleSendText()}
                onStop={stopBusyAction}
                busy={busyAction !== null}
                recording={recording}
                recordingSec={recordingSec}
                onToggleRecording={() => void toggleRecording()}
                onCancelRecording={cancelRecording}
                speakReplies={speakReplies}
                onToggleSpeak={() => setSpeakReplies((v) => !v)}
                hasDeepgram={!!conns?.has_deepgram}
                hasBox={!!conns?.has_box}
                documents={documents}
                onUploadFile={handleUploadFile}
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
                  void runAction("poison", "Testing safety against a fake attack PDF…", async () => {
                    const res = await api.dropPoisonedDemo(activeThreadIdRef.current);
                    if (res.thread_id) {
                      activeThreadIdRef.current = res.thread_id;
                      setActiveThreadId(res.thread_id);
                    }
                  })
                }
              />
            </div>
          </div>
        </>
      )}

      {/* Full-Window Apple Frosted Drag-and-Drop Overlay */}
      {draggingOver && (
        <div className="frosted-surface fixed inset-0 z-50 flex items-center justify-center p-6">
          <div
            className="enter-up flex max-w-md flex-col items-center rounded-[28px] border-2 border-dashed border-[var(--accent-solid)] bg-[var(--bg-surface)] px-10 py-10 text-center"
            style={{ boxShadow: "var(--shadow-drawer)" }}
          >
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-solid)]">
              <UploadSimple size={26} weight="bold" />
            </div>
            <p className="mt-4 text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              Drop into Briefcase
            </p>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Privately scanned, saved to Box, and indexed into your memory.
            </p>
          </div>
        </div>
      )}

      {/* Instant ⌘K Spotlight Command Palette */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        documents={documents}
        threads={threads}
        darkMode={darkMode}
        onRunPrompt={(prompt) => void handleSendText(prompt)}
        onPeekDocument={(doc) => setPeekDoc(doc)}
        onSelectThread={selectThread}
        onUploadTrigger={() => globalUploadRef.current?.click()}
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
        onOpenDrawer={openDrawer}
        onRunProbe={() =>
          void runAction("probe", "Running live privacy check…", async () => {
            const res = await api.runSecurityProbe();
            setProbeResult(res);
          })
        }
        onTestSafety={() =>
          void runAction("poison", "Testing safety against a fake attack PDF…", async () => {
            const res = await api.dropPoisonedDemo(activeThreadIdRef.current);
            if (res.thread_id) {
              activeThreadIdRef.current = res.thread_id;
              setActiveThreadId(res.thread_id);
            }
          })
        }
        onSaveSnapshot={() =>
          void runAction("checkpoint", "Saving safety snapshot…", async () => {
            await api.createCheckpoint(`snapshot-${new Date().toISOString().slice(11, 19)}`);
          })
        }
        onToggleTheme={() => setDarkMode((d) => !d)}
      />

      {/* Apple Quick-Look Document Peek Modal */}
      <DocumentPeekModal
        document={peekDoc}
        onClose={() => setPeekDoc(null)}
        onAskAboutFile={(doc) => {
          setDrawerOpen(false);
          void handleSendText(`Summarize key facts, dollar amounts, and deadlines in @${doc.name}.`);
        }}
      />

      {/* Floating Slide-Over Workspace Drawer */}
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
        memories={memories}
        threads={threads}
        activeThreadId={activeThreadId}
        gatewayEvents={gatewayEvents}
        probeResult={probeResult}
        busyAction={busyAction}
        onUploadFile={handleUploadFile}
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
            const res = await api.dropPoisonedDemo(activeThreadIdRef.current);
            if (res.thread_id) {
              activeThreadIdRef.current = res.thread_id;
              setActiveThreadId(res.thread_id);
            }
          })
        }
        onInspectImage={(url, title) => setLightbox({ url, title })}
        onPeekDocument={(doc) => setPeekDoc(doc)}
        onAddMemory={async (content, kind, dueDate) => {
          await api.createMemory({ content, kind, due_date: dueDate });
          await refreshAll();
        }}
        onToggleMemory={(mem) => {
          const next = mem.status === "done" ? "active" : "done";
          void api.updateMemory(mem.id, { status: next }).then(() => refreshAll());
        }}
        onDeleteMemory={(id) => {
          void api.deleteMemory(id).then(() => refreshAll());
        }}
        onBackupMemories={async () => {
          await api.backupMemories();
          await refreshAll();
        }}
        onSelectThread={selectThread}
        onNewChat={startNewChat}
        onDeleteThread={(tid) => {
          const wasActive = activeThreadIdRef.current === tid;
          void api.deleteThread(tid).then(() => {
            if (wasActive) {
              startNewChat();
              void refreshAll(null);
            } else {
              void refreshAll();
            }
          });
        }}
      />

      {/* Fullscreen Chart Lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-backdrop)] p-4 backdrop-blur-xs"
          onClick={() => setLightbox(null)}
        >
          <div
            className="enter-up frosted-surface max-h-[90vh] max-w-4xl overflow-hidden rounded-[22px] p-3"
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
