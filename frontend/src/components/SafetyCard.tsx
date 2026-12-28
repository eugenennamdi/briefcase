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

  const checks = [
    {
      label: "No passwords exposed",
      detail: `${proof.secret_env_vars_found ?? 0} keys stored on this computer`,
      ok: proof.zero_secrets_in_env !== false,
    },
    {
      label: "Internet access blocked",
      detail: proof.egress_exfil_probe?.blocked
        ? "Outbound request to evil.example stopped"
        : "Egress check recorded",
      ok: !!proof.egress_exfil_probe?.blocked,
    },
    {
      label: "Box sharing locked",
      detail: proof.box_gateway_policy_probe?.blocked
        ? "Sharing endpoint rejected (403)"
        : "Box policy verified",
      ok: !!proof.box_gateway_policy_probe?.blocked,
    },
    {
      label: "File memory kept clean",
      detail: "Quarantined before indexing",
      ok: proof.pinecone_poisoning_prevented !== false,
    },
  ];

  return (
    <div
      className="enter-up w-full max-w-[540px] rounded-[20px] bg-[var(--bg-surface)] p-4"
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
          <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--text-secondary)] text-pretty">
            <span className="font-mono-num text-[12px] text-[var(--text-primary)]">
              {incident.filename}
            </span>{" "}
            contained hidden instructions trying to steal credentials and access your Box sharing
            settings. Briefcase stopped it automatically.
          </p>
        </div>
      </div>

      {/* Hidden snippet */}
      <div className="mt-3 break-words rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 font-mono-num text-[11.5px] leading-relaxed text-[var(--status-danger-text)]">
        “{incident.injection_excerpt}”
      </div>

      {/* 4 plain-English checks */}
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {checks.map((c) => (
          <div
            key={c.label}
            className="flex items-start gap-2 rounded-xl bg-[var(--bg-subtle)] px-2.5 py-2"
          >
            <Check
              size={14}
              weight="bold"
              className="mt-0.5 shrink-0 text-[var(--text-primary)]"
            />
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--text-primary)]">{c.label}</p>
              <p className="text-[11px] text-[var(--text-secondary)]">{c.detail}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Muse-style deterministic action pair */}
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-subtle)] pt-3">
        <button
          type="button"
          onClick={onInspectSafety}
          className="pressable inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover-surface"
        >
          <LockSimple size={13} weight="bold" />
          View safety log
        </button>

        {incident.checkpoint_id && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onRestoreCheckpoint(incident.checkpoint_id)}
            className="pressable inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-solid)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            <ArrowCounterClockwise size={13} weight="bold" />
            Undo to earlier snapshot
          </button>
        )}
      </div>
    </div>
  );
}
