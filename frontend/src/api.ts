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
  VaultDocument,
} from "./types";

export const CLIENT_ID: string = (() => {
  try {
    const existing = sessionStorage.getItem("briefcase-client-id");
    if (existing) return existing;
    const id = `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem("briefcase-client-id", id);
    return id;
  } catch {
    return `c_${Date.now().toString(36)}`;
  }
})();

async function jsonReq<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers || undefined);
  headers.set("X-Briefcase-Client", CLIENT_ID);
  const resp = await fetch(url, { ...init, headers });
  if (!resp.ok) {
    let msg = `HTTP ${resp.status}`;
    const raw = await resp.text().catch(() => "");
    if (raw) {
      try {
        const err = JSON.parse(raw);
        msg = err.detail || err.message || msg;
      } catch {
        msg = raw.slice(0, 220) || msg;
      }
    }
    throw new Error(msg);
  }
  return resp.json() as Promise<T>;
}

export const api = {
  getStatus: () => jsonReq<SystemStatus>("/api/status"),
  getInsights: () => jsonReq<InsightsData>("/api/insights"),
  getDocuments: () => jsonReq<{ documents: VaultDocument[] }>("/api/documents"),
  getIncidents: () => jsonReq<{ incidents: SecurityIncident[] }>("/api/incidents"),
  getGatewayEvents: () => jsonReq<{ events: GatewayEvent[] }>("/api/gateway-events"),
  getArtifacts: () => jsonReq<{ artifacts: ArtifactItem[] }>("/api/artifacts"),
  getBriefings: () => jsonReq<{ briefings: BriefingItem[] }>("/api/briefings"),

  getThreads: () => jsonReq<{ threads: ChatThread[] }>("/api/threads"),
  deleteThread: (threadId: string) =>
    jsonReq<{ ok: boolean }>(`/api/threads/${encodeURIComponent(threadId)}`, { method: "DELETE" }),

  getMemories: () => jsonReq<{ memories: MemoryItem[] }>("/api/memories"),
  createMemory: (payload: {
    content: string;
    kind?: "fact" | "reminder";
    category?: string;
    due_date?: string;
  }) =>
    jsonReq<{ memory: MemoryItem }>("/api/memories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  updateMemory: (
    memoryId: number,
    payload: { status?: "active" | "done"; content?: string; due_date?: string }
  ) =>
    jsonReq<{ memory: MemoryItem }>(`/api/memories/${memoryId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deleteMemory: (memoryId: number) =>
    jsonReq<{ ok: boolean }>(`/api/memories/${memoryId}`, { method: "DELETE" }),
  backupMemories: () =>
    jsonReq<{ ok: boolean; count: number }>("/api/memories/backup", { method: "POST" }),

  getChat: (threadId?: string | null) =>
    jsonReq<{ messages: ChatMessage[]; thread_id: string }>(
      threadId ? `/api/chat?thread_id=${encodeURIComponent(threadId)}` : "/api/chat"
    ),
  clearChat: (threadId?: string | null) =>
    jsonReq<{ ok: boolean }>(
      threadId ? `/api/chat/clear?thread_id=${encodeURIComponent(threadId)}` : "/api/chat/clear",
      { method: "POST" }
    ),

  sendChat: (message: string, speak = false, threadId?: string | null, signal?: AbortSignal) =>
    jsonReq<{ message: ChatMessage; thread?: ChatThread }>("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, speak, thread_id: threadId || undefined }),
      signal,
    }),

  sendVoice: async (blob: Blob, threadId?: string | null, signal?: AbortSignal) => {
    const fd = new FormData();
    const mime = (blob.type || "").toLowerCase();
    const ext = mime.includes("mp4") || mime.includes("m4a")
      ? "m4a"
      : mime.includes("ogg")
      ? "ogg"
      : mime.includes("wav")
      ? "wav"
      : "webm";
    fd.append("audio", blob, `voice.${ext}`);
    const url = threadId
      ? `/api/voice?thread_id=${encodeURIComponent(threadId)}`
      : "/api/voice";
    return jsonReq<{
      transcript: string;
      confidence?: number;
      message: ChatMessage | null;
      thread?: ChatThread;
      note?: string;
    }>(url, { method: "POST", body: fd, signal });
  },

  uploadToBox: async (file: File, threadId?: string | null) => {
    const fd = new FormData();
    fd.append("file", file, file.name);
    const url = threadId
      ? `/api/upload-to-box?thread_id=${encodeURIComponent(threadId)}`
      : "/api/upload-to-box";
    return jsonReq<{ uploaded: Record<string, unknown>; filename?: string }>(url, {
      method: "POST",
      body: fd,
    });
  },

  syncInbox: (opts?: { forceFileId?: string; threadId?: string | null }) => {
    const qs = new URLSearchParams();
    if (opts?.forceFileId) qs.set("force_file_id", opts.forceFileId);
    if (opts?.threadId) qs.set("thread_id", opts.threadId);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return jsonReq<Record<string, unknown>>(`/api/sync${suffix}`, { method: "POST" });
  },
  generateBriefing: () => jsonReq<{ briefing: BriefingItem }>("/api/briefing", { method: "POST" }),
  seedCleanDemo: () => jsonReq<Record<string, unknown>>("/api/demo/seed-clean", { method: "POST" }),
  dropPoisonedDemo: (threadId?: string | null) =>
    jsonReq<{ thread_id?: string }>(
      threadId
        ? `/api/demo/drop-poisoned?thread_id=${encodeURIComponent(threadId)}`
        : "/api/demo/drop-poisoned",
      { method: "POST" }
    ),

  createCheckpoint: (comment: string) =>
    jsonReq<Record<string, unknown>>("/api/checkpoints", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ comment }),
    }),

  restoreCheckpoint: (checkpointId: string, signal?: AbortSignal) =>
    jsonReq<Record<string, unknown>>(`/api/checkpoints/${encodeURIComponent(checkpointId)}/restore`, {
      method: "POST",
      signal,
    }),

  runSecurityProbe: () => jsonReq<SecurityProbeResult>("/api/security/probe", { method: "POST" }),
};
