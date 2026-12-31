export interface ConnectorStatus {
  on_sprite: boolean;
  sprite_name?: string;
  connected: Array<{
    provider: string;
    name: string;
    connection_id: string;
    gateway_base_url: string;
  }>;
  restricted: Array<Record<string, unknown>>;
  has_box: boolean;
  has_pinecone: boolean;
  has_deepgram: boolean;
  has_sprites_control: boolean;
  llm_provider: string | null;
  error?: string;
}

export interface SpriteEnvironment {
  hostname: string;
  platform: string;
  python_version: string;
  total_env_vars: number;
  secret_env_vars_found: number;
  secret_env_var_names: string[];
  zero_secrets_verified: boolean;
  disk_free_gb: number;
  disk_total_gb: number;
  uptime_seconds: number;
  linux_tools: Record<string, boolean>;
}

export interface CheckpointItem {
  id: string;
  comment?: string;
  create_time?: string;
  created_at?: string | number;
  can_restore?: boolean;
}

export interface SystemStatus {
  connectors: ConnectorStatus;
  environment: SpriteEnvironment;
  checkpoints: CheckpointItem[];
  network_policy: { rules?: Array<Record<string, unknown>> };
  automations: Array<Record<string, unknown>>;
  egress_audit: Array<Record<string, unknown>>;
  counts: {
    verified_docs: number;
    quarantined_docs: number;
    incidents: number;
    artifacts: number;
    briefings: number;
    gateway_events: number;
  };
}

export interface VaultDocument {
  id: number;
  box_file_id: string;
  name: string;
  folder: string;
  category: string;
  trust_status: "verified" | "quarantined";
  summary: string;
  extracted_text: string;
  metadata: {
    amount_usd?: number | null;
    key_date?: string;
    key_warning?: string;
    checkpoint_id?: string;
    incident_id?: number;
    stt_model?: string;
    stt_confidence?: number;
    audio_duration_sec?: number;
  };
  pinecone_indexed: boolean;
  updated_at: number;
}

export interface GatewayEvent {
  id: number;
  provider: string;
  method: string;
  path: string;
  status_code: number;
  blocked: boolean;
  latency_ms: number;
  detail: string;
  created_at: number;
}

export interface SecurityIncident {
  id: number;
  filename: string;
  box_file_id: string;
  threat_type: string;
  injection_excerpt: string;
  defense_proof: {
    zero_secrets_in_env?: boolean;
    secret_env_vars_found?: number;
    egress_exfil_probe?: {
      target_url: string;
      blocked: boolean;
      exit_code: number;
      latency_ms: number;
      detail: string;
    };
    box_gateway_policy_probe?: {
      path: string;
      blocked: boolean;
      status_code: number;
      detail: string;
    };
    pinecone_poisoning_prevented?: boolean;
    checkpoint_before_ingest?: string;
    rules_triggered?: string[];
  };
  checkpoint_id: string;
  quarantined: boolean;
  created_at: number;
}

export interface ArtifactItem {
  id: number;
  name: string;
  kind: "chart" | "csv" | "pdf" | "report" | "audio";
  local_path: string;
  box_file_id: string;
  description: string;
  created_at: number;
}

export interface SourceCitation {
  filename: string;
  category?: string;
  summary?: string;
  score?: number | null;
}

export interface AttentionItem {
  id: string;
  kind: "deadline" | "security" | "reminder";
  filename: string;
  title: string;
  detail: string;
  due_date?: string;
  days_left?: number | null;
  action_label: string;
  action_prompt: string;
}

export interface InsightsData {
  total_tracked_spend: number;
  spend_by_category: Array<{ category: string; total: number; count: number }>;
  verified_count: number;
  quarantined_count: number;
  attention_items: AttentionItem[];
}

export interface TaskProgressStep {
  id: string;
  label: string;
  status: "running" | "done" | "error";
  elapsed_ms?: number;
}

export interface BriefingItem {
  id: number;
  title: string;
  script_text: string;
  audio_filename: string;
  box_file_id: string;
  docs_count: number;
  incidents_count: number;
  created_at: number;
}

export interface ChatThread {
  id: string;
  title: string;
  summary: string;
  message_count: number;
  last_preview: string;
  created_at: number;
  updated_at: number;
}

export interface MemoryItem {
  id: number;
  kind: "fact" | "reminder";
  content: string;
  category: string;
  due_date: string;
  status: "active" | "done";
  source: string;
  pinecone_id: string;
  created_at: number;
  updated_at: number;
}

export interface ChatMessage {
  id: number;
  thread_id?: string;
  role: "user" | "assistant" | "incident";
  content: string;
  tools: Array<{
    name: string;
    args: Record<string, unknown>;
    result_preview: string;
    code_preview?: string;
    stdout_preview?: string;
    latency_ms?: number;
  }>;
  audio_filename: string;
  artifacts: ArtifactItem[];
  sources?: SourceCitation[];
  created_at: number;
}

export interface SecurityProbeResult {
  environment: SpriteEnvironment;
  egress_probe: {
    target_url: string;
    blocked: boolean;
    exit_code: number;
    latency_ms: number;
    detail: string;
  };
  box_policy_probe: {
    path: string;
    blocked: boolean;
    status_code: number;
    detail: string;
  };
  fly_egress_audit: Array<Record<string, unknown>>;
}
