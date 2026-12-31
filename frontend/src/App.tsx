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
import { AUDIO_PLAY_EVENT, AudioBar } from "./components/AudioBar";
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

const SUGGESTED_ACTIONS: Array<{ label: string; prompt?: string; kind?: "attack" }> = [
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
    label: "Simulate a prompt-injection attack",
    kind: "attack",
  },
];

function formatBriefingHeading(b: BriefingItem): string {
  const ts = b.created_at > 1e12 ? b.created_at : b.created_at * 1000;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "Morning briefing";
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today’s morning briefing";
  const short = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `Morning briefing · ${short}`;
}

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
  const [speakReplies, setSpeakReplies] = useState<boolean>(() => {
    try {
      return localStorage.getItem("briefcase-speak") === "1";
    } catch {
      return false;
    }
  });
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const busyActionRef = useRef<string | null>(null);
  const [liveStage, setLiveStage] = useState<string>("");
  const [liveSteps, setLiveSteps] = useState<TaskProgressStep[]>([]);
  const [pendingUserText, setPendingUserText] = useState<string | null>(null);
  const [autoPlayMessageId, setAutoPlayMessageId] = useState<number | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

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
  const micStreamRef = useRef<MediaStream | null>(null);
  const startingMicRef = useRef(false);
  const chunksRef = useRef<Blob[]>([]);
  const discardRecordingRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatScrollRef = useRef<HTMLElement>(null);
  const globalUploadRef = useRef<HTMLInputElement>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const dragDepthRef = useRef(0);
  const refreshGenRef = useRef(0);
  const actionGenRef = useRef(0);
  const sseRefreshTimerRef = useRef<number | null>(null);
  const successTimerRef = useRef<number | null>(null);

  const flashSuccess = useCallback((msg: string) => {
    setSuccessNotice(msg);
    if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current);
    successTimerRef.current = window.setTimeout(() => setSuccessNotice(null), 3600);
  }, []);

  // Instant light/dark switch + keep iOS Safari theme-color meta synced
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("no-transitions");
    root.classList.toggle("dark", darkMode);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", darkMode ? "#111114" : "#ffffff");
    try {
      localStorage.setItem("briefcase-theme", darkMode ? "dark" : "light");
    } catch {}
    const id = window.setTimeout(() => root.classList.remove("no-transitions"), 30);
    return () => window.clearTimeout(id);
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem("briefcase-speak", speakReplies ? "1" : "0");
    } catch {}
  }, [speakReplies]);

  // Global ⌘K shortcut + centralized top-most Escape priority stack
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setLightbox(null);
        setPeekDoc(null);
        setPaletteOpen((v) => !v);
        return;
      }
      if (e.key === "Escape") {
        if (lightbox) {
          e.preventDefault();
          setLightbox(null);
        } else if (paletteOpen) {
          e.preventDefault();
          setPaletteOpen(false);
        } else if (peekDoc) {
          e.preventDefault();
          setPeekDoc(null);
        } else if (drawerOpen) {
          e.preventDefault();
          setDrawerOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox, paletteOpen, peekDoc, drawerOpen]);

  // Release mic tracks cleanly if component unmounts mid-recording
  useEffect(() => {
    return () => {
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (sseRefreshTimerRef.current !== null) window.clearTimeout(sseRefreshTimerRef.current);
      if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current);
    };
  }, []);

  useEffect(() => {
    activeThreadIdRef.current = activeThreadId;
    try {
      if (activeThreadId) localStorage.setItem("briefcase-thread-id", activeThreadId);
      else localStorage.removeItem("briefcase-thread-id");
    } catch {}
  }, [activeThreadId]);

  const refreshAll = useCallback(async (threadOverride?: string | null) => {
    const gen = ++refreshGenRef.current;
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
      if (gen !== refreshGenRef.current) return;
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
      if (gen === refreshGenRef.current) {
        setErrorNotice(err instanceof Error ? err.message : "Could not reach Briefcase");
      }
    }
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (sseRefreshTimerRef.current !== null) window.clearTimeout(sseRefreshTimerRef.current);
    sseRefreshTimerRef.current = window.setTimeout(() => {
      sseRefreshTimerRef.current = null;
      void refreshAll();
    }, 350);
  }, [refreshAll]);

  useEffect(() => {
    void refreshAll();
    const es = new EventSource("/api/events");
    es.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data);
        const evClient = parsed.data?.client_id ? String(parsed.data.client_id) : "";
        const evThread = parsed.data?.thread_id ? String(parsed.data.thread_id) : "";
        const isOwnClient = evClient === CLIENT_ID;
        const isOwnThread = evThread !== "" && evThread === activeThreadIdRef.current;
        const isLocalOps =
          !evClient &&
          (busyActionRef.current === "sync" ||
            busyActionRef.current === "upload" ||
            busyActionRef.current === "briefing" ||
            busyActionRef.current === "seed" ||
            busyActionRef.current === "poison");
        const isOwnEvent = isOwnClient || isOwnThread || isLocalOps;

        if (parsed.type === "gateway_event" && parsed.data) {
          const incoming = parsed.data as GatewayEvent;
          setGatewayEvents((prev) =>
            prev.some((e) => e.id === incoming.id) ? prev : [incoming, ...prev.slice(0, 79)]
          );
        } else if (parsed.type === "voice_transcribed" && parsed.data?.transcript) {
          if (isOwnClient || isOwnThread) {
            setPendingUserText(String(parsed.data.transcript));
            setLiveStage("Thinking through your files…");
          }
        } else if (parsed.type === "agent_step" && parsed.data?.message) {
          if (isOwnEvent) {
            setLiveStage(String(parsed.data.message));
          }
        } else if (parsed.type === "task_progress" && parsed.data?.id) {
          if (isOwnClient || isOwnThread) {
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
          if (!busyActionRef.current) setLiveStage("");
          scheduleRefresh();
        }
      } catch {
        // ignore heartbeat
      }
    };
    return () => es.close();
  }, [refreshAll, scheduleRefresh]);

  useEffect(() => {
    const el = chatScrollRef.current;
    const nearBottom = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    if (nearBottom || pendingUserText !== null) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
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
    if (busyActionRef.current !== null) return false;
    const myGen = ++actionGenRef.current;
    busyActionRef.current = key;
    setErrorNotice(null);
    setBusyAction(key);
    setLiveStage(stageLabel);
    setLiveSteps([]);
    try {
      await fn();
      if (actionGenRef.current === myGen) {
        await refreshAll();
      }
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return false;
      }
      if (actionGenRef.current === myGen) {
        const raw = err instanceof Error ? err.message : String(err);
        if (raw.includes("503") || raw.includes("UNAVAILABLE") || raw.includes("high demand")) {
          setErrorNotice("The AI provider is briefly busy. Please try sending again.");
        } else {
          setErrorNotice(raw.slice(0, 180));
        }
      }
      return false;
    } finally {
      if (actionGenRef.current === myGen) {
        chatAbortRef.current = null;
        busyActionRef.current = null;
        setBusyAction(null);
        setLiveStage("");
        setLiveSteps([]);
        setPendingUserText(null);
      }
    }
  };

  const handleUploadFile = (file: File) => {
    void runAction("upload", `Uploading ${file.name} to Box Vault…`, async () => {
      const up = await api.uploadToBox(file, activeThreadIdRef.current);
      const fid = String((up.uploaded as Record<string, unknown>)?.id || "");
      const sync = await api.syncInbox({
        forceFileId: fid || undefined,
        threadId: activeThreadIdRef.current || undefined,
      });
      const qCount = Number(sync.quarantined_count || 0);
      if (qCount > 0) {
        flashSuccess(`Quarantined suspicious file ${file.name} — zero data exposed.`);
      } else {
        flashSuccess(`Uploaded & indexed ${up.filename || file.name} in Box Vault.`);
      }
    });
  };

  const startNewChat = () => {
    if (busyActionRef.current !== null) return;
    activeThreadIdRef.current = null;
    setActiveThreadId(null);
    setMessages([]);
    setPendingUserText(null);
  };

  const selectThread = (threadId: string) => {
    if (busyActionRef.current !== null) return;
    activeThreadIdRef.current = threadId;
    setActiveThreadId(threadId);
    void refreshAll(threadId);
  };

  const stopBusyAction = () => {
    if (busyActionRef.current !== "chat" && busyActionRef.current !== "voice") return;
    actionGenRef.current += 1;
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    busyActionRef.current = null;
    setBusyAction(null);
    setLiveStage("");
    setLiveSteps([]);
    setPendingUserText(null);
  };

  const handleSendText = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || busyActionRef.current !== null) return;
    setDrawerOpen(false);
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
    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== "inactive") {
      mr.stop();
    } else {
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    setRecording(false);
  };

  const toggleRecording = async () => {
    if (recording) {
      discardRecordingRef.current = false;
      const mr = mediaRecorderRef.current;
      if (mr && mr.state !== "inactive") mr.stop();
      setRecording(false);
      return;
    }
    if (startingMicRef.current || busyActionRef.current !== null) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setErrorNotice("Voice recording is not supported in this browser.");
      return;
    }
    startingMicRef.current = true;
    setErrorNotice(null);
    window.dispatchEvent(new CustomEvent(AUDIO_PLAY_EVENT, { detail: "mic" }));
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const preferredMime = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ].find((t) => typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(t));
      const mr = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      chunksRef.current = [];
      discardRecordingRef.current = false;
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onerror = () => {
        stream?.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
        setRecording(false);
        setErrorNotice("Voice recording stopped unexpectedly. Please try again.");
      };
      mr.onstop = () => {
        stream?.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
        if (discardRecordingRef.current) {
          chunksRef.current = [];
          return;
        }
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || preferredMime || "audio/webm" });
        if (blob.size < 1000) {
          setErrorNotice("Recording was too short — hold a second longer and speak clearly.");
          return;
        }
        const controller = new AbortController();
        chatAbortRef.current = controller;
        void runAction("voice", "Transcribing with Deepgram Nova-3…", async () => {
          const res = await api.sendVoice(blob, activeThreadIdRef.current, controller.signal);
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
      mr.start(250);
      setRecording(true);
    } catch (err) {
      stream?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotFoundError") {
        setErrorNotice("No microphone was detected on this device.");
      } else if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setErrorNotice("Microphone access was denied.");
      } else {
        setErrorNotice("Could not start voice recording in this browser.");
      }
    } finally {
      startingMicRef.current = false;
    }
  };

  const openDocumentByName = (filename: string) => {
    const found = documents.find((d) => d.name.toLowerCase() === filename.toLowerCase());
    if (found) setPeekDoc(found);
    else openDrawer("files");
  };

  const triggerAttackDemo = () =>
    void runAction("poison", "Testing Fly.io Sprite locks against a malicious PDF…", async () => {
      const res = await api.dropPoisonedDemo(activeThreadIdRef.current);
      if (res.thread_id) {
        activeThreadIdRef.current = res.thread_id;
        setActiveThreadId(res.thread_id);
      }
    });

  const handleRestoreCheckpoint = (id: string) =>
    void runAction("restore", `Rewinding Fly.io Sprite to ${id}…`, async () => {
      const t0 = performance.now();
      let restarted = false;
      let serverMs = 0;
      const ctrl = new AbortController();
      const timeoutId = window.setTimeout(() => ctrl.abort(), 6000);
      try {
        const res = await api.restoreCheckpoint(id, ctrl.signal);
        serverMs = Number(res.latency_ms || 0);
        restarted = Boolean(res.restarting);
      } catch (err) {
        const isTimeoutAbort = err instanceof DOMException && err.name === "AbortError";
        const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
        // Genuine restore swaps the Sprite rootfs & reboots the VM, which drops or hangs the live proxy socket
        const isExpectedVmReboot =
          isTimeoutAbort ||
          msg.includes("bridge closed") ||
          msg.includes("bridge_error") ||
          msg.includes("http 502") ||
          msg.includes("http 503") ||
          msg.includes("failed to fetch") ||
          msg.includes("networkerror") ||
          msg.includes("load failed");
        if (!isExpectedVmReboot) throw err;
        restarted = true;
      } finally {
        window.clearTimeout(timeoutId);
      }

      if (restarted) {
        // Poll /api/health with a short per-probe timeout until the rewound Sprite VM is online
        let healthy = false;
        for (let i = 0; i < 16; i += 1) {
          await new Promise((r) => window.setTimeout(r, 600));
          const probeCtrl = new AbortController();
          const probeTimer = window.setTimeout(() => probeCtrl.abort(), 2000);
          try {
            const h = await fetch("/api/health", { cache: "no-store", signal: probeCtrl.signal });
            if (h.ok) {
              healthy = true;
              break;
            }
          } catch {
            // Sprite still booting into restored snapshot
          } finally {
            window.clearTimeout(probeTimer);
          }
        }
        if (!healthy) {
          throw new Error("Sprite is taking longer than expected to wake after rewind. Refresh in a moment.");
        }
      }

      // If the rolled-back snapshot predates the current chat thread, return cleanly to the Hero
      activeThreadIdRef.current = null;
      setActiveThreadId(null);
      setMessages([]);
      setDrawerOpen(false);
      const elapsed = serverMs || Math.round(performance.now() - t0);
      flashSuccess(`Rewound Fly.io Sprite to ${id} (${elapsed}ms).`);
    });

  const conns = status?.connectors;
  const verifiedCount = documents.filter((d) => d.trust_status === "verified").length;
  const latestBriefing = briefings[0] ?? null;
  const topAttention = insights?.attention_items?.[0] ?? null;
  const canAbortBusy = busyAction === "chat" || busyAction === "voice";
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
        if (e.dataTransfer.types.includes("Files") && conns?.has_box && !busyAction) {
          setDraggingOver(true);
        }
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
          {messages.length > 0 ? (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={startNewChat}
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
          ) : (
            <div className="flex shrink-0 items-center gap-1.5 py-1 pr-1 sm:gap-2 sm:pr-2">
              <img
                src="/briefcase-emblem.png"
                alt="Briefcase"
                className="h-6 w-6 object-contain sm:h-7 sm:w-7"
                style={{ filter: "drop-shadow(0 2px 4px rgba(0, 80, 200, 0.22))" }}
              />
              <span className="text-[15px] font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[15.5px]">
                Briefcase
              </span>
            </div>
          )}

          {messages.length > 0 && (
            <button
              type="button"
              disabled={busyAction !== null}
              aria-label="New conversation"
              title="New conversation"
              onClick={startNewChat}
              className="pressable hover-surface inline-flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:h-8 sm:w-auto sm:px-2.5"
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
            className="pressable hover-surface inline-flex h-9 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 text-xs font-medium text-[var(--text-primary)] sm:h-8 sm:gap-1.5 sm:px-3"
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
            className="pressable hover-surface inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 text-xs font-medium text-[var(--text-primary)] sm:h-8 sm:px-3"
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
            className="pressable hover-surface flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
          >
            {darkMode ? <Sun size={15} weight="bold" /> : <Moon size={15} weight="bold" />}
          </button>
        </div>
      </header>

      {/* Fixed Top Toasts (z-[60] so drawer/modal errors & snapshot restore confirmations are always visible) */}
      {(errorNotice || successNotice) && (
        <div className="pointer-events-none fixed inset-x-3.5 top-16 z-[60] flex flex-col items-center gap-2 sm:inset-x-auto sm:left-1/2 sm:w-full sm:max-w-[540px] sm:-translate-x-1/2">
          {errorNotice && (
            <div
              role="alert"
              className="enter-up pointer-events-auto flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-2 text-xs text-[var(--status-danger-text)]"
              style={{ boxShadow: "var(--shadow-popover)" }}
            >
              <span className="min-w-0 flex-1">{errorNotice}</span>
              <button
                type="button"
                aria-label="Dismiss error"
                onClick={() => setErrorNotice(null)}
                className="pressable flex h-7 w-7 shrink-0 items-center justify-center rounded-full hover:bg-black/5"
              >
                <X size={14} weight="bold" />
              </button>
            </div>
          )}
          {successNotice && (
            <div
              role="status"
              className="enter-up pointer-events-auto flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)]"
              style={{ boxShadow: "var(--shadow-popover)" }}
            >
              <span className="inline-flex min-w-0 flex-1 items-center gap-2">
                <Check size={13} weight="bold" className="shrink-0 text-[var(--accent-solid)]" />
                <span className="truncate">{successNotice}</span>
              </span>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setSuccessNotice(null)}
                className="pressable flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              >
                <X size={13} weight="bold" />
              </button>
            </div>
          )}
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

            {/* Floating Hero Composer (opens popovers downward so mobile header never clips them) */}
            <div className="mt-5 w-full sm:mt-7">
              <Composer
                value={input}
                onChange={setInput}
                onSend={() => void handleSendText()}
                onStop={canAbortBusy ? stopBusyAction : undefined}
                popoverDirection="down"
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
                  void runAction("sync", "Syncing Box Vault…", async () => {
                    await api.syncInbox();
                    flashSuccess("Box Vault synced.");
                  })
                }
                onGenerateBriefing={() =>
                  void runAction("briefing", "Recording spoken briefing with Deepgram Aura…", async () => {
                    await api.generateBriefing();
                    flashSuccess("New morning briefing recorded & saved to Box.");
                  })
                }
                onSeedSample={() =>
                  void runAction("seed", "Loading sample multimodal vault into Box…", async () => {
                    await api.seedCleanDemo();
                    flashSuccess("Sample multimodal files synced.");
                  })
                }
                onTestSafety={triggerAttackDemo}
              />
            </div>

            {/* Live Hero progress indicator when uploading, syncing, or recording briefing */}
            {busyAction && (
              <div className="mt-4 flex w-full justify-center">
                <TaskProgress
                  steps={liveSteps}
                  fallbackLabel={liveStage || "Working on your request…"}
                />
              </div>
            )}

            {/* Proactive Cards Row: Attention Card + Morning Briefing */}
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
                            {topAttention.days_left < 0
                              ? "Overdue"
                              : topAttention.days_left === 0
                                ? "Due today"
                                : `${topAttention.days_left}d left`}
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
                          {topAttention.filename.toLowerCase().includes("lease")
                            ? "Read lease"
                            : "Read file"}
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
                        {formatBriefingHeading(latestBriefing)}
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
                  onClick={() => {
                    if (item.kind === "attack") triggerAttackDemo();
                    else if (item.prompt) void handleSendText(item.prompt);
                  }}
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

            {/* Quiet Monochrome Fly.io Sprites Trust Line */}
            <button
              type="button"
              onClick={() => openDrawer("safety")}
              className="mt-5 text-center text-[11.5px] text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-secondary)]"
            >
              Air-gapped Fly.io Sprite · {status?.environment?.secret_env_vars_found ?? 0} stored secrets · Box · Pinecone · Deepgram
            </button>
          </div>
        </main>
      ) : (
        /* ACTIVE CONVERSATION VIEW */
        <>
          <main
            ref={chatScrollRef}
            className="relative z-10 flex-1 overflow-y-auto px-3.5 pb-6 pt-5 sm:px-4 sm:pb-8 sm:pt-8"
          >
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
                        onRestoreCheckpoint={handleRestoreCheckpoint}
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
                const egressLocked = (status?.network_policy?.rules ?? []).some(
                  (r) => String(r.action || "").toLowerCase() === "deny"
                );
                const boxBlocked =
                  probeResult?.box_policy_probe?.blocked ??
                  gatewayEvents.some((ev) => ev.blocked && ev.path.includes("/collaborations"));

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
                                {!conns?.has_box
                                  ? "Offline"
                                  : boxBlocked
                                    ? "Blocked (403)"
                                    : "Unverified"}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Clickable Source Citations with subtle Pinecone relevance score */}
                      {m.sources && m.sources.length > 0 && (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5">
                          {m.sources.slice(0, 6).map((src) => (
                            <button
                              key={src.filename}
                              type="button"
                              onClick={() => openDocumentByName(src.filename)}
                              className="pressable hover-surface inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            >
                              <FileTypeIcon
                                filename={src.filename}
                                size={12}
                                className="shrink-0 text-[var(--accent-solid)]"
                              />
                              <span className="max-w-[220px] truncate">{src.filename}</span>
                              {typeof src.score === "number" && src.score > 0.1 && (
                                <span className="font-mono-num text-[10.5px] text-[var(--text-tertiary)]">
                                  {Math.round(Math.min(0.99, src.score) * 100)}%
                                </span>
                              )}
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
                                  <div className="flex items-center justify-between gap-2 px-3.5 py-2 text-xs">
                                    <div className="flex min-w-0 items-center gap-2">
                                      <span className="font-mono-num truncate text-[11.5px] font-medium text-[var(--text-primary)]">
                                        {art.name}
                                      </span>
                                      {art.box_file_id && (
                                        <a
                                          href={`https://app.box.com/file/${encodeURIComponent(art.box_file_id)}`}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-text)]"
                                        >
                                          Box
                                          <ArrowSquareOut size={10} weight="bold" />
                                        </a>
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
                                      className="pressable inline-flex shrink-0 items-center gap-1 text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
                                className="pressable hover-surface inline-flex max-w-full items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)]"
                              >
                                <DownloadSimple
                                  size={14}
                                  weight="bold"
                                  className="shrink-0 text-[var(--accent-solid)]"
                                />
                                <span className="font-mono-num min-w-0 truncate text-[11.5px]">
                                  {art.name}
                                </span>
                                {art.box_file_id && (
                                  <span className="shrink-0 text-[11px] text-[var(--text-tertiary)]">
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
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(m.content);
                              setCopiedId(m.id);
                              window.setTimeout(
                                () => setCopiedId((cur) => (cur === m.id ? null : cur)),
                                1500
                              );
                            } catch {
                              setErrorNotice("Could not copy to clipboard.");
                            }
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
                onStop={canAbortBusy ? stopBusyAction : undefined}
                popoverDirection="up"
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
                  void runAction("sync", "Syncing Box Vault…", async () => {
                    await api.syncInbox();
                    flashSuccess("Box Vault synced.");
                  })
                }
                onGenerateBriefing={() =>
                  void runAction("briefing", "Recording spoken briefing with Deepgram Aura…", async () => {
                    await api.generateBriefing();
                    flashSuccess("New morning briefing recorded & saved to Box.");
                  })
                }
                onSeedSample={() =>
                  void runAction("seed", "Loading sample multimodal vault into Box…", async () => {
                    await api.seedCleanDemo();
                    flashSuccess("Sample multimodal files synced.");
                  })
                }
                onTestSafety={triggerAttackDemo}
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
          void runAction("sync", "Syncing Box Vault…", async () => {
            await api.syncInbox();
            flashSuccess("Box Vault synced.");
          })
        }
        onGenerateBriefing={() =>
          void runAction("briefing", "Recording spoken briefing with Deepgram Aura…", async () => {
            await api.generateBriefing();
            flashSuccess("New morning briefing recorded & saved to Box.");
          })
        }
        onRunProbe={() =>
          void runAction("probe", "Running live privacy check…", async () => {
            const res = await api.runSecurityProbe();
            setProbeResult(res);
          })
        }
        onCreateCheckpoint={() =>
          void runAction("checkpoint", "Saving Sprite snapshot…", async () => {
            const res = await api.createCheckpoint(`snapshot-${new Date().toISOString().slice(11, 19)}`);
            const ms = Number(res.latency_ms || 0);
            flashSuccess(`Saved Sprite snapshot${ms ? ` in ${ms}ms` : ""}.`);
          })
        }
        onRestoreCheckpoint={handleRestoreCheckpoint}
        onTestSafety={triggerAttackDemo}
        onInspectImage={(url, title) => setLightbox({ url, title })}
        onPeekDocument={(doc) => setPeekDoc(doc)}
        onAddMemory={async (content, kind, dueDate) => {
          try {
            await api.createMemory({ content, kind, due_date: dueDate });
            await refreshAll();
          } catch (err) {
            setErrorNotice(err instanceof Error ? err.message : "Could not save memory");
            throw err;
          }
        }}
        onToggleMemory={(mem) => {
          const next = mem.status === "done" ? "active" : "done";
          void api
            .updateMemory(mem.id, { status: next })
            .then(() => refreshAll())
            .catch((err) => setErrorNotice(err instanceof Error ? err.message : "Could not update reminder"));
        }}
        onDeleteMemory={(id) => {
          void api
            .deleteMemory(id)
            .then(() => refreshAll())
            .catch((err) => setErrorNotice(err instanceof Error ? err.message : "Could not delete memory"));
        }}
        onBackupMemories={async () => {
          try {
            await api.backupMemories();
            await refreshAll();
            flashSuccess("Backed up personal memory to Box /Organized.");
          } catch (err) {
            setErrorNotice(err instanceof Error ? err.message : "Could not back up memory");
            throw err;
          }
        }}
        onSelectThread={selectThread}
        onNewChat={startNewChat}
        onDeleteThread={(tid) => {
          const wasActive = activeThreadIdRef.current === tid;
          void api
            .deleteThread(tid)
            .then(() => {
              if (wasActive) {
                startNewChat();
                void refreshAll(null);
              } else {
                void refreshAll();
              }
            })
            .catch((err) => setErrorNotice(err instanceof Error ? err.message : "Could not delete conversation"));
        }}
      />

      {/* Fullscreen Chart Lightbox (opaque card + solid paper backing so underlying text never ghosts through) */}
      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-backdrop)] p-4 backdrop-blur-sm"
          onClick={() => setLightbox(null)}
        >
          <div
            className="enter-up flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-[22px] bg-[var(--bg-surface)] p-3.5"
            style={{ boxShadow: "var(--shadow-drawer)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2.5 flex items-center justify-between gap-3 px-1">
              <span className="font-mono-num truncate text-xs font-medium text-[var(--text-primary)]">
                {lightbox.title}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <a
                  href={lightbox.url}
                  download={lightbox.title}
                  aria-label="Download chart"
                  className="pressable hover-surface inline-flex h-8 items-center gap-1 rounded-full border border-[var(--border-subtle)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <DownloadSimple size={13} weight="bold" />
                  <span>Save</span>
                </a>
                <button
                  type="button"
                  onClick={() => setLightbox(null)}
                  aria-label="Close preview"
                  className="pressable hover-surface flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <X size={16} weight="bold" />
                </button>
              </div>
            </div>
            <div className="flex items-center justify-center overflow-auto rounded-2xl bg-white p-3">
              <img
                src={lightbox.url}
                alt={lightbox.title}
                className="max-h-[76dvh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Instant ⌘K Spotlight Command Palette (rendered last at z-[55] so it always layers cleanly on top) */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        documents={documents}
        threads={threads}
        darkMode={darkMode}
        busy={busyAction !== null}
        hasBox={!!conns?.has_box}
        onRunPrompt={(prompt) => void handleSendText(prompt)}
        onPeekDocument={(doc) => setPeekDoc(doc)}
        onSelectThread={selectThread}
        onUploadTrigger={() => globalUploadRef.current?.click()}
        onSyncBox={() =>
          void runAction("sync", "Syncing Box Vault…", async () => {
            await api.syncInbox();
            flashSuccess("Box Vault synced.");
          })
        }
        onGenerateBriefing={() =>
          void runAction("briefing", "Recording spoken briefing with Deepgram Aura…", async () => {
            await api.generateBriefing();
            flashSuccess("New morning briefing recorded & saved to Box.");
          })
        }
        onOpenDrawer={openDrawer}
        onRunProbe={() =>
          void runAction("probe", "Running live privacy check…", async () => {
            const res = await api.runSecurityProbe();
            setProbeResult(res);
          })
        }
        onTestSafety={triggerAttackDemo}
        onSaveSnapshot={() =>
          void runAction("checkpoint", "Saving Sprite snapshot…", async () => {
            const res = await api.createCheckpoint(`snapshot-${new Date().toISOString().slice(11, 19)}`);
            const ms = Number(res.latency_ms || 0);
            flashSuccess(`Saved Sprite snapshot${ms ? ` in ${ms}ms` : ""}.`);
          })
        }
        onToggleTheme={() => setDarkMode((d) => !d)}
      />
    </div>
  );
}
