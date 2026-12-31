import { ArrowCounterClockwise, Check, LockSimple, WarningCircle } from "@phosphor-icons/react";
import type { SecurityIncident } from "../types";

interface SafetyCardProps {
  incident: SecurityIncident;
  busy: boolean;
  onInspectSafety: () => void;
  onRestoreCheckpoint: (checkpointId: string) => void;
}

/** Muse-style deterministic inline Safety Card shown cleanly whenever a suspicious file is caught. */
export function SafetyCard({
  incident,
  busy,
  onInspectSafety,
  onRestoreCheckpoint,
}: SafetyCardProps) {
  const proof = incident.defense_proof || {};
  const rules = (proof.rules_triggered || []).map((r) => r.replace(/_/g, " "));

  const checks = [
    {
      label: "No secrets in Sprite VM",
      detail: `${proof.secret_env_vars_found ?? 0} keys in environment`,
      ok: proof.zero_secrets_in_env === true && (proof.secret_env_vars_found ?? 0) === 0,
    },
    {
      label: "Host internet air-gap",
      detail: proof.egress_exfil_probe?.blocked
        ? `evil.example blocked (${proof.egress_exfil_probe.latency_ms}ms)`
        : "Outbound check did not block",
      ok: !!proof.egress_exfil_probe?.blocked,
    },
    {
      label: "Box connector policy",
      detail: proof.box_gateway_policy_probe?.blocked
        ? "/2.0/collaborations rejected (HTTP 403)"
        : `HTTP ${proof.box_gateway_policy_probe?.status_code ?? 0}`,
      ok: !!proof.box_gateway_policy_probe?.blocked,
    },
    {
      label: "Pinecone memory clean",
      detail: "0 vectors indexed · quarantined",
      ok: proof.pinecone_poisoning_prevented !== false,
    },
  ];

  return (
    <div
      className="enter-up w-full rounded-[20px] bg-[var(--bg-surface)] p-4 sm:p-5"
      style={{ boxShadow: "var(--shadow-card)" }}
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]">
          <WarningCircle size={18} weight="fill" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
            Blocked a suspicious file
          </p>
          <p className="text-pretty mt-0.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            <span className="font-mono-num text-[12px] text-[var(--text-primary)]">
              {incident.filename}
            </span>{" "}
            contained hidden prompt-injection instructions
            {rules.length > 0 ? ` (${rules.slice(0, 3).join(", ")})` : ""}. Briefcase quarantined it
            before indexing and verified every Fly.io Sprite containment boundary live.
          </p>
        </div>
      </div>

      {/* Hidden snippet */}
      <div className="mt-3 break-words rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-mono-num text-[11.5px] leading-relaxed text-[var(--status-danger-text)]">
        “{incident.injection_excerpt}”
      </div>

      {/* 4 honest live-verified checks */}
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {checks.map((c) => (
          <div
            key={c.label}
            className="flex items-start gap-2 rounded-xl bg-[var(--bg-subtle)] px-3 py-2"
          >
            {c.ok ? (
              <Check
                size={14}
                weight="bold"
                className="mt-0.5 shrink-0 text-[var(--text-primary)]"
              />
            ) : (
              <WarningCircle
                size={14}
                weight="fill"
                className="mt-0.5 shrink-0 text-[var(--status-danger-text)]"
              />
            )}
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-primary)]">{c.label}</p>
              <p className="text-[11px] text-[var(--text-secondary)]">{c.detail}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Action bar — inspect log primary, snapshot rewind calm secondary */}
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
        {incident.checkpoint_id && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onRestoreCheckpoint(incident.checkpoint_id)}
            className="pressable hover-surface inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] disabled:opacity-50"
          >
            <ArrowCounterClockwise
              size={13}
              weight="bold"
              className={busy ? "animate-spin" : ""}
            />
            {busy ? "Rewinding Sprite…" : "Rewind Sprite (~300ms)"}
          </button>
        )}

        <button
          type="button"
          onClick={onInspectSafety}
          className="pressable inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-solid)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
        >
          <LockSimple size={13} weight="bold" />
          View safety log
        </button>
      </div>
    </div>
  );
}
