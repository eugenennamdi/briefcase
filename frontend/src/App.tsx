import { useCallback, useEffect, useRef, useState } from "react";
import {
  Briefcase,
  Cpu,
  Headphones,
  Loader2,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  ShieldCheck,
  Square,
  Terminal,
  Volume2,
  X,
} from "lucide-react";
import { api } from "./api";
import { AudioBar } from "./components/AudioBar";
import { MarkdownText } from "./components/MarkdownText";
import { SecurityPerimeter } from "./components/SecurityPerimeter";
import { VaultPanel } from "./components/VaultPanel";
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

const QUICK_PROMPTS = [
  "Total my Q4 receipts, generate a dark-themed spending bar chart PNG + CSV ledger, and upload both to Box.",
  "Check my lease document — are there any auto-renewal traps or hard deadlines I need to act on?",
  "Run a full zero-trust security audit on this Sprite and report what is protected.",
];

export default function App() {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [documents, setDocuments] = useState<VaultDocument[]>([]);
  const [incidents, setIncidents] = useState<SecurityIncident[]>([]);
  const [gatewayEvents, setGatewayEvents] = useState<GatewayEvent[]>([]);
  const [artifacts, setArtifacts] = useState<ArtifactItem[]>([]);
  const [briefings, setBriefings] = useState<BriefingItem[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [probeResult, setProbeResult] = useState<SecurityProbeResult | null>(null);

  const [input, setInput] = useState("");
  const [speakReplies, setSpeakReplies] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [liveStage, setLiveStage] = useState<string>("");
  const [sseConnected, setSseConnected] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [showBriefingScript, setShowBriefingScript] = useState(false);
  const [mobilePane, setMobilePane] = useState<"agent" | "vault" | "perimeter">("agent");
  const [lightbox, setLightbox] = useState<{ url: string; title: string } | null>(null);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const chatEndRef = useRef<HTMLDivElement>(null);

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
      setBannerError(err instanceof Error ? err.message : "Failed to connect to Sprite backend");
    }
  }, []);

  useEffect(() => {
    void refreshAll();
    const es = new EventSource("/api/events");
    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);
    es.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data);
        if (parsed.type === "gateway_event" && parsed.data) {
          setGatewayEvents((prev) => [parsed.data as GatewayEvent, ...prev.slice(0, 79)]);
        } else if (parsed.type === "agent_step" && parsed.data?.message) {
          setLiveStage(String(parsed.data.message));
        } else if (parsed.type === "security_incident" && parsed.data) {
          setIncidents((prev) => [parsed.data as SecurityIncident, ...prev]);
          void refreshAll();
        } else if (
          parsed.type === "sync_complete" ||
          parsed.type === "briefing_created" ||
          parsed.type === "checkpoint_created"
        ) {
          setLiveStage("");
          void refreshAll();
        }
      } catch {
        // Ignore heartbeat frames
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

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBannerError(null);
    setBusyAction(key);
    try {
      await fn();
      await refreshAll();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
      setLiveStage("");
    }
  };

  const handleSendText = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || busyAction) return;
    setInput("");
    await runAction("chat", async () => {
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
    setBannerError(null);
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
        void runAction("voice", async () => {
          setLiveStage("Transcribing voice via Deepgram Nova-3 Connector...");
          const res = await api.sendVoice(blob);
          if (res.message?.audio_filename) {
            const audio = new Audio(`/api/artifacts/${encodeURIComponent(res.message.audio_filename)}`);
            audio.play().catch(() => {});
          }
        });
      };
      mediaRecorderRef.current = mr;
      mr.start();
      setRecording(true);
    } catch {
      setBannerError("Microphone permission denied or unavailable.");
    }
  };

  const latestBriefing = briefings[0] ?? null;
  const conns = status?.connectors;

  const connectorPills = [
    { label: "Box", ok: !!conns?.has_box },
    { label: "Pinecone", ok: !!conns?.has_pinecone },
    { label: "Deepgram", ok: !!conns?.has_deepgram },
    { label: conns?.llm_provider ? `LLM:${conns.llm_provider}` : "LLM", ok: !!conns?.llm_provider },
    { label: "Control", ok: !!conns?.has_sprites_control },
  ];

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#0B0D10] text-[#F3F1EC]">
      {/* Top Status & Connector Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232833] bg-[#0E1116] px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-950/40">
            <Briefcase className="h-4 w-4 text-emerald-400" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-editorial text-2xl leading-none tracking-tight text-[#F3F1EC]">
                Briefcase
              </h1>
              <span className="font-mono-tech inline-flex items-center gap-1.5 rounded-full border border-[#252B37] bg-[#141820] px-2 py-0.5 text-[10px] text-[#A1A8B6]">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    sseConnected ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
                sprite://{conns?.sprite_name || "briefcase"}
              </span>
            </div>
            <p className="text-[11px] text-[#8C94A4]">
              Zero-Trust Personal Chief of Staff · Fly.io Sprites 2
            </p>
          </div>
        </div>

        {/* Connector Pills */}
        <div className="hidden items-center gap-1.5 xl:flex">
          {connectorPills.map((p) => (
            <span
              key={p.label}
              className={`font-mono-tech inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] ${
                p.ok
                  ? "border-emerald-500/25 bg-emerald-950/30 text-emerald-200"
                  : "border-[#232833] bg-[#141820] text-[#6B7280]"
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${p.ok ? "bg-emerald-400" : "bg-[#4B5563]"}`} />
              {p.label}
            </span>
          ))}
        </div>

        {/* Global Actions */}
        <div className="flex items-center gap-2">
          <span className="font-mono-tech hidden items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-950/30 px-2.5 py-1 text-[11px] font-medium text-emerald-300 sm:inline-flex">
            <ShieldCheck className="h-3.5 w-3.5" />
            {status?.environment.zero_secrets_verified ? "0 SECRETS IN ENV" : "CHECKING ENV"}
          </span>

          <button
            type="button"
            disabled={!conns?.has_box || busyAction !== null}
            onClick={() => runAction("sync", async () => { await api.syncInbox(); })}
            className="pressable inline-flex items-center gap-1.5 rounded-lg border border-[#2B3342] bg-[#181C24] px-3 py-1.5 text-xs font-medium text-[#F3F1EC] hover:border-[#3D475B] disabled:opacity-45"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busyAction === "sync" ? "animate-spin" : ""}`} />
            Sync Box
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => runAction("briefing", async () => { await api.generateBriefing(); })}
            className="pressable inline-flex items-center gap-1.5 rounded-lg bg-[#F3F1EC] px-3 py-1.5 text-xs font-semibold text-[#0B0D10] hover:bg-white disabled:opacity-45"
          >
            <Headphones className="h-3.5 w-3.5" />
            {busyAction === "briefing" ? "Recording..." : "Morning Brief"}
          </button>
        </div>
      </header>

      {/* Error Notice */}
      {bannerError && (
        <div className="flex items-center justify-between border-b border-red-500/30 bg-red-950/40 px-4 py-2 text-xs text-red-200">
          <span className="font-mono-tech">{bannerError}</span>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            className="pressable rounded p-0.5 hover:bg-red-900/40"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Mobile Pane Switcher */}
      <div className="grid grid-cols-3 gap-1 border-b border-[#232833] bg-[#0E1116] p-2 lg:hidden">
        {(["agent", "vault", "perimeter"] as const).map((pane) => (
          <button
            key={pane}
            type="button"
            onClick={() => setMobilePane(pane)}
            className={`pressable rounded-md py-1.5 text-xs font-medium capitalize ${
              mobilePane === pane ? "bg-[#1D2330] text-[#F3F1EC]" : "text-[#8C94A4]"
            }`}
          >
            {pane}
          </button>
        ))}
      </div>

      {/* Main 3-Column Operations Grid */}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden p-3 lg:grid-cols-12">
        {/* Left: Box Vault & Artifacts */}
        <div className={`min-h-0 h-full overflow-hidden lg:col-span-3 lg:block ${mobilePane === "vault" ? "block" : "hidden"}`}>
          <VaultPanel
            documents={documents}
            artifacts={artifacts}
            busyAction={busyAction}
            hasBox={!!conns?.has_box}
            onUploadFile={(file) =>
              runAction("upload", async () => {
                await api.uploadToBox(file);
                await api.syncInbox();
              })
            }
            onSeedClean={() => runAction("seed", async () => { await api.seedCleanDemo(); })}
            onDropPoisoned={() => runAction("poison", async () => { await api.dropPoisonedDemo(); })}
            onInspectImage={(url, title) => setLightbox({ url, title })}
          />
        </div>

        {/* Center: Voice Chief of Staff + Morning Briefing */}
        <section
          className={`flex min-h-0 h-full flex-col overflow-hidden rounded-xl border border-[#232833] bg-[#12151B] lg:col-span-5 lg:flex ${
            mobilePane === "agent" ? "flex" : "hidden"
          }`}
        >
          {/* Compact Morning Briefing Bar */}
          <div className="border-b border-[#232833] bg-[#151921] px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Volume2 className="h-4 w-4 text-amber-400" />
                <div>
                  <p className="text-xs font-semibold text-[#F3F1EC]">
                    {latestBriefing ? latestBriefing.title : "Daily Audio Briefing"}
                  </p>
                  <p className="font-mono-tech text-[10px] text-[#8C94A4]">
                    {latestBriefing
                      ? `Deepgram Aura + ffmpeg · ${latestBriefing.docs_count} ${
                          latestBriefing.docs_count === 1 ? "doc" : "docs"
                        } · ${latestBriefing.incidents_count} ${
                          latestBriefing.incidents_count === 1 ? "threat" : "threats"
                        } blocked`
                      : "Scheduled Sprite Automation · wakes from sleep-to-zero"}
                  </p>
                </div>
              </div>
              {latestBriefing && (
                <button
                  type="button"
                  onClick={() => setShowBriefingScript((v) => !v)}
                  className="pressable rounded border border-[#2B3342] px-2 py-0.5 font-mono-tech text-[10px] text-[#A1A8B6] hover:text-[#F3F1EC]"
                >
                  {showBriefingScript ? "Hide Script" : "Script"}
                </button>
              )}
            </div>
            {latestBriefing?.audio_filename && (
              <div className="mt-2">
                <AudioBar
                  src={`/api/artifacts/${encodeURIComponent(latestBriefing.audio_filename)}`}
                  accent="amber"
                  compact
                />
              </div>
            )}
            {showBriefingScript && latestBriefing && (
              <p className="mt-2 rounded-md border border-[#232833] bg-[#0B0D10] p-2.5 text-xs leading-relaxed text-[#C8CFD9]">
                {latestBriefing.script_text}
              </p>
            )}
          </div>

          {/* Chat & Execution Feed */}
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col justify-center py-6">
                <p className="font-editorial text-3xl text-[#F3F1EC]">
                  Talk to your isolated Linux chief of staff.
                </p>
                <p className="mt-2 max-w-md text-xs leading-relaxed text-[#8C94A4]">
                  Ask by voice or text. Briefcase searches verified Pinecone memory, runs real
                  Python & matplotlib inside this Sprite, uploads outputs back to Box, and never
                  holds a single API key in memory.
                </p>

                <div className="mt-5 space-y-2">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleSendText(q)}
                      className="pressable hover-lift block w-full rounded-lg border border-[#232833] bg-[#161A22] px-3.5 py-2.5 text-left text-xs text-[#D1D5DB] hover:bg-[#1B202B] disabled:opacity-50"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`enter-subtle flex flex-col ${
                    m.role === "user" ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      m.role === "user"
                        ? "bg-[#F3F1EC] font-medium text-[#0B0D10]"
                        : "border border-[#232833] bg-[#161A22] text-[#E5E7EB]"
                    }`}
                  >
                    {m.tools && m.tools.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {m.tools.map((t, idx) => (
                          <span
                            key={idx}
                            className="font-mono-tech inline-flex items-center gap-1 rounded bg-[#0B0D10] px-1.5 py-0.5 text-[10px] text-emerald-300"
                          >
                            <Terminal className="h-2.5 w-2.5" />
                            {t.name}
                          </span>
                        ))}
                      </div>
                    )}

                    {m.role === "assistant" ? (
                      <MarkdownText content={m.content} />
                    ) : (
                      <div className="whitespace-pre-wrap">{m.content}</div>
                    )}

                    {m.artifacts && m.artifacts.length > 0 && (
                      <div className="mt-2.5 space-y-2">
                        {m.artifacts.map((art) =>
                          art.kind === "chart" ? (
                            <button
                              key={art.id}
                              type="button"
                              onClick={() =>
                                setLightbox({
                                  url: `/api/artifacts/${encodeURIComponent(art.name)}`,
                                  title: art.name,
                                })
                              }
                              className="pressable block w-full overflow-hidden rounded-lg border border-[#2A303D] bg-[#0F172A]"
                            >
                              <img
                                src={`/api/artifacts/${encodeURIComponent(art.name)}`}
                                alt={art.name}
                                className="min-h-[160px] max-h-56 w-full object-contain"
                              />
                            </button>
                          ) : (
                            <a
                              key={art.id}
                              href={`/api/artifacts/${encodeURIComponent(art.name)}`}
                              download={art.name}
                              className="font-mono-tech inline-flex items-center gap-1.5 rounded border border-emerald-500/30 bg-emerald-950/30 px-2 py-1 text-[11px] text-emerald-200"
                            >
                              {art.name} {art.box_file_id ? "· Uploaded to Box ✓" : ""}
                            </a>
                          )
                        )}
                      </div>
                    )}

                    {m.audio_filename && (
                      <div className="mt-2.5">
                        <AudioBar
                          src={`/api/artifacts/${encodeURIComponent(m.audio_filename)}`}
                          accent="emerald"
                          compact
                        />
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}

            {/* Live Stage Indicator */}
            {(liveStage || busyAction) && (
              <div className="enter-subtle flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-950/20 px-3 py-2 font-mono-tech text-[11px] text-emerald-200">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                <span>{liveStage || "Executing inside Sprite..."}</span>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Voice + Text Command Composer */}
          <div className="border-t border-[#232833] bg-[#0E1116] p-3">
            <div className="flex items-center gap-2">
              {/* Push-to-Talk Deepgram Orb */}
              <div className="relative">
                {recording && (
                  <span className="recording-ring pointer-events-none absolute inset-0 rounded-full bg-red-500/40" />
                )}
                <button
                  type="button"
                  disabled={!conns?.has_deepgram || (busyAction !== null && !recording)}
                  onClick={() => void toggleRecording()}
                  title={
                    conns?.has_deepgram
                      ? "Click to record voice command (Deepgram Nova-3)"
                      : "Connect Deepgram connector to enable voice"
                  }
                  className={`pressable relative flex h-10 w-10 items-center justify-center rounded-full border ${
                    recording
                      ? "border-red-400 bg-red-600 text-white"
                      : "border-emerald-500/40 bg-emerald-950/50 text-emerald-300 hover:bg-emerald-950/80"
                  } disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  {recording ? (
                    <Square className="h-3.5 w-3.5 fill-current" />
                  ) : conns?.has_deepgram ? (
                    <Mic className="h-4 w-4" />
                  ) : (
                    <MicOff className="h-4 w-4" />
                  )}
                </button>
              </div>

              <input
                type="text"
                value={input}
                disabled={recording || busyAction !== null}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendText();
                  }
                }}
                placeholder={
                  recording
                    ? `Listening (${recordingSec}s)... click stop to send to Deepgram`
                    : "Ask Briefcase to analyze receipts, check deadlines, or audit security..."
                }
                className="flex-1 rounded-lg border border-[#232833] bg-[#141820] px-3 py-2.5 text-xs text-[#F3F1EC] placeholder-[#6B7280] focus:border-emerald-500/50 focus:outline-none disabled:opacity-60"
              />

              <button
                type="button"
                disabled={!input.trim() || busyAction !== null || recording}
                onClick={() => void handleSendText()}
                className="pressable flex h-10 w-10 items-center justify-center rounded-lg bg-[#F3F1EC] text-[#0B0D10] hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2 flex items-center justify-between px-1 font-mono-tech text-[10px] text-[#6B7280]">
              <span className="inline-flex items-center gap-1">
                <Cpu className="h-3 w-3" />
                {status?.environment.linux_tools?.pdftotext ? "pdftotext" : "pypdf"} ·{" "}
                {status?.environment.linux_tools?.ffmpeg ? "ffmpeg" : "no-ffmpeg"} · Python{" "}
                {status?.environment.python_version || "3"}
              </span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[#9DA5B4]">
                <input
                  type="checkbox"
                  checked={speakReplies}
                  onChange={(e) => setSpeakReplies(e.target.checked)}
                  className="accent-emerald-500"
                />
                Speak replies (Deepgram)
              </label>
            </div>
          </div>
        </section>

        {/* Right: Zero-Trust Security Perimeter HUD */}
        <div
          className={`min-h-0 h-full overflow-hidden lg:col-span-4 lg:block ${
            mobilePane === "perimeter" ? "block" : "hidden"
          }`}
        >
          <SecurityPerimeter
            status={status}
            gatewayEvents={gatewayEvents}
            incidents={incidents}
            probeResult={probeResult}
            busyAction={busyAction}
            onRunProbe={() =>
              runAction("probe", async () => {
                const res = await api.runSecurityProbe();
                setProbeResult(res);
              })
            }
            onCreateCheckpoint={() =>
              runAction("checkpoint", async () => {
                await api.createCheckpoint(`manual-${new Date().toISOString().slice(11, 19)}`);
              })
            }
            onRestoreCheckpoint={(id) =>
              runAction("restore", async () => {
                await api.restoreCheckpoint(id);
              })
            }
          />
        </div>
      </main>

      {/* Chart Lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          onClick={() => setLightbox(null)}
        >
          <div
            className="enter-subtle max-h-[90vh] max-w-4xl overflow-hidden rounded-xl border border-[#2E3645] bg-[#12151B] p-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono-tech text-xs text-[#F3F1EC]">{lightbox.title}</span>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="pressable rounded p-1 text-[#8C94A4] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img src={lightbox.url} alt={lightbox.title} className="max-h-[80vh] w-auto rounded-lg" />
          </div>
        </div>
      )}
    </div>
  );
}
