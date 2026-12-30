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
    try {
      const err = await resp.json();
      msg = err.detail || err.message || msg;
    } catch {
      msg = (await resp.text()) || msg;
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

  sendVoice: async (blob: Blob, threadId?: string | null) => {
    const fd = new FormData();
    fd.append("audio", blob, "voice.webm");
    const url = threadId
      ? `/api/voice?thread_id=${encodeURIComponent(threadId)}`
      : "/api/voice";
    return jsonReq<{
      transcript: string;
      confidence?: number;
      message: ChatMessage | null;
      thread?: ChatThread;
      note?: string;
    }>(url, { method: "POST", body: fd });
  },

  uploadToBox: async (file: File) => {
    const fd = new FormData();
    fd.append("file", file, file.name);
    return jsonReq<{ uploaded: Record<string, unknown> }>("/api/upload-to-box", {
      method: "POST",
      body: fd,
    });
  },

  syncInbox: () => jsonReq<Record<string, unknown>>("/api/sync", { method: "POST" }),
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

  restoreCheckpoint: (checkpointId: string) =>
    jsonReq<Record<string, unknown>>(`/api/checkpoints/${encodeURIComponent(checkpointId)}/restore`, {
      method: "POST",
    }),

  runSecurityProbe: () => jsonReq<SecurityProbeResult>("/api/security/probe", { method: "POST" }),
};
