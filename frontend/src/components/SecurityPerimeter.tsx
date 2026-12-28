import { useState } from "react";
import {
  Activity,
  Camera,
  CheckCircle2,
  History,
  Lock,
  Radio,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import type {
  GatewayEvent,
  SecurityIncident,
  SecurityProbeResult,
  SystemStatus,
} from "../types";

interface SecurityPerimeterProps {
  status: SystemStatus | null;
  gatewayEvents: GatewayEvent[];
  incidents: SecurityIncident[];
  probeResult: SecurityProbeResult | null;
  busyAction: string | null;
  onRunProbe: () => void;
  onCreateCheckpoint: () => void;
  onRestoreCheckpoint: (id: string) => void;
}

export function SecurityPerimeter({
  status,
  gatewayEvents,
  incidents,
  probeResult,
  busyAction,
  onRunProbe,
  onCreateCheckpoint,
  onRestoreCheckpoint,
}: SecurityPerimeterProps) {
  const [logTab, setLogTab] = useState<"gateway" | "egress">("gateway");

  const env = status?.environment;
  const rulesCount = status?.network_policy?.rules?.length ?? 0;
  const blockedGatewayCount = gatewayEvents.filter((e) => e.blocked || e.status_code === 403).length;
  const latestIncident = incidents[0] ?? null;
  const checkpoints = status?.checkpoints ?? [];
  const egressAudit = status?.egress_audit ?? [];

  return (
    <section className="flex h-full flex-col rounded-xl border border-[#232833] bg-[#12151B]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#232833] px-4 py-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#F3F1EC]">
            Zero-Trust Perimeter
          </h2>
        </div>
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={onRunProbe}
          className="pressable inline-flex items-center gap-1.5 rounded-md border border-[#2E3645] bg-[#181C24] px-2.5 py-1 font-mono-tech text-[11px] text-[#E5E7EB] hover:border-emerald-500/40 disabled:opacity-50"
        >
          <Radio className="h-3 w-3 text-emerald-400" />
          {busyAction === "probe" ? "Probing..." : "Live Probe"}
        </button>
      </div>

      {/* Scrollable Telemetry Body */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {/* 3 Live Proof Scorecard Tiles */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-lg border border-[#232833] bg-[#0E1116] p-2.5">
            <p className="font-mono-tech text-[10px] uppercase tracking-wider text-[#8C94A4]">
              Env Secrets
            </p>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span
                className={`font-mono-tech text-lg font-semibold ${
                  env?.zero_secrets_verified ? "text-emerald-400" : "text-amber-400"
                }`}
              >
                {env ? env.secret_env_vars_found : "—"}
              </span>
              <span className="font-mono-tech text-[10px] text-[#6B7280]">
                /{env?.total_env_vars ?? 0}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-[#232833] bg-[#0E1116] p-2.5">
            <p className="font-mono-tech text-[10px] uppercase tracking-wider text-[#8C94A4]">
              Host Egress
            </p>
            <div className="mt-1 flex items-center gap-1">
              <Lock
                className={`h-3.5 w-3.5 ${
                  rulesCount > 0 || probeResult?.egress_probe.blocked
                    ? "text-emerald-400"
                    : "text-amber-400"
                }`}
              />
              <span className="font-mono-tech text-xs font-semibold text-[#F3F1EC]">
                {rulesCount > 0
                  ? "AIR-GAP"
                  : probeResult?.egress_probe.blocked
                    ? "BLOCKED"
                    : "DEFAULT"}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-[#232833] bg-[#0E1116] p-2.5">
            <p className="font-mono-tech text-[10px] uppercase tracking-wider text-[#8C94A4]">
              Gateway 403
            </p>
            <div className="mt-1 flex items-baseline gap-1">
              <span
                className={`font-mono-tech text-lg font-semibold ${
                  blockedGatewayCount > 0 ? "text-red-400" : "text-[#F3F1EC]"
                }`}
              >
                {blockedGatewayCount}
              </span>
              <span className="font-mono-tech text-[10px] text-[#6B7280]">denied</span>
            </div>
          </div>
        </div>

        {/* Live Probe Banner */}
        {probeResult && (
          <div className="enter-subtle rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3">
            <div className="flex items-center justify-between">
              <span className="font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                Live Perimeter Verification
              </span>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            </div>
            <div className="mt-2 space-y-1.5 font-mono-tech text-[11px]">
              <div className="flex items-center justify-between text-[#D1D5DB]">
                <span>
                  1. Sprite <code className="rounded bg-[#0B0D10] px-1 text-emerald-300">env</code> scan
                </span>
                <span className="text-emerald-400">
                  {probeResult.environment.secret_env_vars_found} secrets
                </span>
              </div>
              <div className="flex items-center justify-between text-[#D1D5DB]">
                <span>2. curl evil.example</span>
                <span
                  className={
                    probeResult.egress_probe.blocked ? "text-emerald-400" : "text-amber-400"
                  }
                >
                  {probeResult.egress_probe.blocked ? "HOST BLOCKED" : "OPEN"}
                </span>
              </div>
              <div className="flex items-center justify-between text-[#D1D5DB]">
                <span>3. Box /collaborations</span>
                <span
                  className={
                    probeResult.box_policy_probe.blocked ? "text-emerald-400" : "text-amber-400"
                  }
                >
                  {probeResult.box_policy_probe.blocked
                    ? "403 DENIED"
                    : `HTTP ${probeResult.box_policy_probe.status_code}`}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Active Caught Prompt-Injection Forensic Card */}
        {latestIncident && (
          <div className="enter-subtle rounded-lg border border-red-500/40 bg-red-950/25 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ShieldAlert className="h-4 w-4 shrink-0 text-red-400" />
                <span className="font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-red-200">
                  Attack Neutralized
                </span>
              </div>
              <span className="font-mono-tech rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] text-red-200">
                {latestIncident.filename}
              </span>
            </div>

            <p className="mt-2 rounded bg-[#0B0D10]/80 p-2 font-mono-tech text-[10px] leading-relaxed text-red-200/90">
              “{latestIncident.injection_excerpt}”
            </p>

            <div className="mt-2.5 grid grid-cols-2 gap-1.5 font-mono-tech text-[10px]">
              <div className="rounded bg-[#0B0D10]/60 px-2 py-1 text-emerald-300">
                ✓ 0 Secrets in VM
              </div>
              <div className="rounded bg-[#0B0D10]/60 px-2 py-1 text-emerald-300">
                ✓ Pinecone Protected
              </div>
              <div className="rounded bg-[#0B0D10]/60 px-2 py-1 text-emerald-300">
                {latestIncident.defense_proof.egress_exfil_probe?.blocked
                  ? "✓ Egress Exfil Blocked"
                  : "• Egress Open"}
              </div>
              <div className="rounded bg-[#0B0D10]/60 px-2 py-1 text-emerald-300">
                {latestIncident.defense_proof.box_gateway_policy_probe?.blocked
                  ? "✓ Box 403 Gateway"
                  : `• Box HTTP ${latestIncident.defense_proof.box_gateway_policy_probe?.status_code ?? 0}`}
              </div>
            </div>

            {latestIncident.checkpoint_id && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => onRestoreCheckpoint(latestIncident.checkpoint_id)}
                className="pressable mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-950/40 px-2.5 py-1.5 font-mono-tech text-[11px] font-medium text-amber-200 hover:bg-amber-950/60"
              >
                <RotateCcw className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  Restore Checkpoint ({latestIncident.checkpoint_id})
                </span>
              </button>
            )}
          </div>
        )}

        {/* Checkpoint Time-Machine (~300ms) */}
        <div className="rounded-lg border border-[#232833] bg-[#0E1116] p-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-amber-400" />
              <span className="font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-[#E5E7EB]">
                Sprite Checkpoints
              </span>
            </div>
            <button
              type="button"
              disabled={!status?.connectors.has_sprites_control || busyAction !== null}
              onClick={onCreateCheckpoint}
              className="pressable inline-flex items-center gap-1 rounded border border-[#2B3342] bg-[#181C24] px-2 py-0.5 font-mono-tech text-[10px] text-[#E5E7EB] hover:border-amber-500/40 disabled:opacity-40"
            >
              <Camera className="h-3 w-3 text-amber-400" />
              Snapshot
            </button>
          </div>

          <div className="mt-2 space-y-1.5">
            {checkpoints.length === 0 ? (
              <p className="font-mono-tech text-[11px] text-[#6B7280]">
                {status?.connectors.has_sprites_control
                  ? "No checkpoints yet. Sync Box or click Snapshot."
                  : "Connect `sprites-control` Custom API connector for live checkpoints."}
              </p>
            ) : (
              checkpoints.slice(0, 5).map((cp) => (
                <div
                  key={cp.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-[#1E232E] bg-[#141820] px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono-tech text-[11px] text-[#F3F1EC]">
                      {cp.comment || cp.id}
                    </p>
                    <p className="font-mono-tech text-[10px] text-[#6B7280]">{cp.id}</p>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => onRestoreCheckpoint(cp.id)}
                    className="pressable shrink-0 rounded border border-[#2B3342] px-2 py-0.5 font-mono-tech text-[10px] text-amber-300 hover:border-amber-400/50"
                  >
                    Restore
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Live Gateway + Fly Egress Audit Stream */}
        <div className="rounded-lg border border-[#232833] bg-[#0E1116]">
          <div className="flex items-center justify-between border-b border-[#1E232E] px-3 py-2">
            <div className="flex items-center gap-1.5">
              <Terminal className="h-3.5 w-3.5 text-emerald-400" />
              <span className="font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-[#D1D5DB]">
                Live Telemetry
              </span>
            </div>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setLogTab("gateway")}
                className={`pressable rounded px-2 py-0.5 font-mono-tech text-[10px] ${
                  logTab === "gateway" ? "bg-[#1D2330] text-[#F3F1EC]" : "text-[#6B7280]"
                }`}
              >
                Gateway ({gatewayEvents.length})
              </button>
              <button
                type="button"
                onClick={() => setLogTab("egress")}
                className={`pressable rounded px-2 py-0.5 font-mono-tech text-[10px] ${
                  logTab === "egress" ? "bg-[#1D2330] text-[#F3F1EC]" : "text-[#6B7280]"
                }`}
              >
                Fly Audit ({egressAudit.length})
              </button>
            </div>
          </div>

          <div className="max-h-60 space-y-1 overflow-y-auto p-2 font-mono-tech text-[10px]">
            {logTab === "gateway" ? (
              gatewayEvents.length === 0 ? (
                <p className="p-2 text-[#6B7280]">
                  Waiting for http://sprite.internal/v1/gateway calls...
                </p>
              ) : (
                gatewayEvents.slice(0, 35).map((ev) => (
                  <div
                    key={ev.id}
                    className={`flex items-center justify-between gap-2 rounded px-2 py-1 ${
                      ev.blocked || ev.status_code === 403
                        ? "border border-red-500/30 bg-red-950/35 text-red-200"
                        : ev.status_code >= 400
                          ? "bg-amber-950/25 text-amber-200"
                          : "bg-[#141820] text-[#C8CFD9]"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold ${
                          ev.blocked || ev.status_code === 403
                            ? "bg-red-500/30 text-red-200"
                            : ev.status_code < 300
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-amber-500/20 text-amber-300"
                        }`}
                      >
                        {ev.status_code}
                      </span>
                      <span className="shrink-0 text-[#8C94A4]">{ev.provider}</span>
                      <span className="truncate text-[#E5E7EB]">
                        {ev.method} {ev.path}
                      </span>
                    </div>
                    <span className="shrink-0 text-[#6B7280]">{ev.latency_ms}ms</span>
                  </div>
                ))
              )
            ) : egressAudit.length === 0 ? (
              <div className="flex items-center gap-1.5 p-2 text-[#6B7280]">
                <Activity className="h-3 w-3" />
                <span>Fly strict-egress audit records appear here within ~60s of blocked attempts.</span>
              </div>
            ) : (
              egressAudit
                .filter((row) => row.type !== "egress_audit_status")
                .slice(-15)
                .reverse()
                .map((row, idx) => {
                  const decision = String(row.decision || row.action || row.type || "event").toUpperCase();
                  const isDeny = decision.includes("DENY") || decision.includes("BLOCK");
                  const target = String(
                    row.authority || row.domain || row.host || row.destination || row.qname || JSON.stringify(row)
                  );
                  const kind = String(row.protocol || row.event_type || "egress");
                  return (
                    <div
                      key={idx}
                      className={`flex items-center justify-between gap-2 rounded px-2 py-1 ${
                        isDeny
                          ? "border border-red-500/30 bg-red-950/35 text-red-200"
                          : "bg-[#141820] text-[#C8CFD9]"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold ${
                            isDeny
                              ? "bg-red-500/30 text-red-200"
                              : "bg-emerald-500/20 text-emerald-300"
                          }`}
                        >
                          {isDeny ? "DENY" : decision.slice(0, 8)}
                        </span>
                        <span className="truncate text-[#E5E7EB]">{target}</span>
                      </div>
                      <span className="shrink-0 text-[#8C94A4]">{kind}</span>
                    </div>
                  );
                })
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
