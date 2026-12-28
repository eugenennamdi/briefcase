import type {
  ArtifactItem,
  BriefingItem,
  ChatMessage,
  GatewayEvent,
  InsightsData,
  SecurityIncident,
  SecurityProbeResult,
  SystemStatus,
  VaultDocument,
} from "./types";

async function jsonReq<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, init);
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
  getChat: () => jsonReq<{ messages: ChatMessage[] }>("/api/chat"),
  clearChat: () => jsonReq<{ ok: boolean }>("/api/chat/clear", { method: "POST" }),

  sendChat: (message: string, speak = false) =>
    jsonReq<{ message: ChatMessage }>("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, speak }),
    }),

  sendVoice: async (blob: Blob) => {
    const fd = new FormData();
    fd.append("audio", blob, "voice.webm");
    return jsonReq<{ transcript: string; confidence?: number; message: ChatMessage | null; note?: string }>(
      "/api/voice",
      { method: "POST", body: fd }
    );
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
  dropPoisonedDemo: () => jsonReq<Record<string, unknown>>("/api/demo/drop-poisoned", { method: "POST" }),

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
