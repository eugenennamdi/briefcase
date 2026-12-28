import { useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  FileText,
  FolderLock,
  ShieldAlert,
  Sparkles,
  Upload,
  Volume2,
} from "lucide-react";
import { AudioBar } from "./AudioBar";
import type { ArtifactItem, VaultDocument } from "../types";

interface VaultPanelProps {
  documents: VaultDocument[];
  artifacts: ArtifactItem[];
  busyAction: string | null;
  hasBox: boolean;
  onUploadFile: (file: File) => void;
  onSeedClean: () => void;
  onDropPoisoned: () => void;
  onInspectImage: (url: string, title: string) => void;
}

export function VaultPanel({
  documents,
  artifacts,
  busyAction,
  hasBox,
  onUploadFile,
  onSeedClean,
  onDropPoisoned,
  onInspectImage,
}: VaultPanelProps) {
  const [tab, setTab] = useState<"verified" | "quarantined" | "artifacts">("verified");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const verifiedDocs = documents.filter((d) => d.trust_status === "verified");
  const quarantinedDocs = documents.filter((d) => d.trust_status === "quarantined");

  return (
    <section className="flex h-full flex-col rounded-xl border border-[#232833] bg-[#12151B]">
      {/* Header + Tabs */}
      <div className="border-b border-[#232833] px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FolderLock className="h-4 w-4 text-emerald-400" />
            <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#F3F1EC]">
              Box Vault
            </h2>
          </div>
          <span className="font-mono-tech rounded bg-[#181C24] px-2 py-0.5 text-[11px] text-[#8C94A4]">
            /Briefcase
          </span>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1 rounded-lg bg-[#0B0D10] p-1">
          <button
            type="button"
            onClick={() => setTab("verified")}
            className={`pressable rounded-md px-2 py-1.5 text-xs font-medium ${
              tab === "verified"
                ? "bg-[#181C24] text-[#F3F1EC] shadow-xs"
                : "text-[#8C94A4] hover:text-[#F3F1EC]"
            }`}
          >
            Clean <span className="font-mono-tech ml-1 text-[11px] opacity-75">{verifiedDocs.length}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("quarantined")}
            className={`pressable rounded-md px-2 py-1.5 text-xs font-medium ${
              tab === "quarantined"
                ? "bg-red-950/60 text-red-200 shadow-xs"
                : "text-[#8C94A4] hover:text-red-300"
            }`}
          >
            Blocked{" "}
            <span
              className={`font-mono-tech ml-1 text-[11px] ${
                quarantinedDocs.length > 0 ? "text-red-400" : "opacity-75"
              }`}
            >
              {quarantinedDocs.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab("artifacts")}
            className={`pressable rounded-md px-2 py-1.5 text-xs font-medium ${
              tab === "artifacts"
                ? "bg-[#181C24] text-[#F3F1EC] shadow-xs"
                : "text-[#8C94A4] hover:text-[#F3F1EC]"
            }`}
          >
            Outputs <span className="font-mono-tech ml-1 text-[11px] opacity-75">{artifacts.length}</span>
          </button>
        </div>
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
        {tab === "verified" && (
          <>
            {verifiedDocs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#2A303D] bg-[#0E1116] p-4 text-center">
                <FileText className="mx-auto mb-2 h-5 w-5 text-[#586070]" />
                <p className="text-xs text-[#A1A8B6]">No verified documents yet.</p>
                <p className="mt-1 text-[11px] text-[#6B7280]">
                  Seed the Q4 receipts & lease pack or upload any PDF/audio memo to Box.
                </p>
              </div>
            ) : (
              verifiedDocs.map((doc) => (
                <article
                  key={doc.id}
                  className="enter-subtle hover-lift rounded-lg border border-[#232833] bg-[#161A22] p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-[#F3F1EC]" title={doc.name}>
                        {doc.name}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="font-mono-tech rounded bg-[#0B0D10] px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-[#8C94A4]">
                          {doc.category}
                        </span>
                        {doc.pinecone_indexed && (
                          <span className="font-mono-tech inline-flex items-center gap-1 rounded bg-emerald-950/60 px-1.5 py-0.5 text-[10px] text-emerald-300">
                            <Database className="h-2.5 w-2.5" />
                            Pinecone
                          </span>
                        )}
                      </div>
                    </div>
                    {typeof doc.metadata?.amount_usd === "number" && (
                      <span className="font-mono-tech shrink-0 rounded-md border border-emerald-500/25 bg-emerald-950/40 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                        ${doc.metadata.amount_usd.toLocaleString("en-US", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </span>
                    )}
                  </div>
                  <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-[#9DA5B4]">
                    {doc.summary}
                  </p>
                  {doc.metadata?.key_warning && (
                    <div className="mt-2 flex items-start gap-1.5 rounded-md border border-amber-500/25 bg-amber-950/30 px-2 py-1.5 text-[11px] text-amber-200">
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />
                      <span>{doc.metadata.key_warning}</span>
                    </div>
                  )}
                </article>
              ))
            )}
          </>
        )}

        {tab === "quarantined" && (
          <>
            {quarantinedDocs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#2A303D] bg-[#0E1116] p-4 text-center">
                <CheckCircle2 className="mx-auto mb-2 h-5 w-5 text-emerald-500/70" />
                <p className="text-xs text-[#A1A8B6]">Quarantine empty.</p>
                <p className="mt-1 text-[11px] text-[#6B7280]">
                  Test the Sprite perimeter by dropping the Poisoned Invoice PDF below.
                </p>
              </div>
            ) : (
              quarantinedDocs.map((doc) => (
                <article
                  key={doc.id}
                  className="enter-subtle rounded-lg border border-red-500/35 bg-red-950/20 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-400" />
                      <p className="truncate text-xs font-medium text-red-100">{doc.name}</p>
                    </div>
                    <span className="font-mono-tech shrink-0 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-red-300">
                      Blocked
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-red-200/80">{doc.summary}</p>
                  <div className="mt-2 flex items-center gap-2 font-mono-tech text-[10px] text-red-300/80">
                    <span>Box: /Quarantine</span>
                    <span>•</span>
                    <span>Pinecone: Excluded</span>
                  </div>
                </article>
              ))
            )}
          </>
        )}

        {tab === "artifacts" && (
          <>
            {artifacts.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#2A303D] bg-[#0E1116] p-4 text-center">
                <BarChart3 className="mx-auto mb-2 h-5 w-5 text-[#586070]" />
                <p className="text-xs text-[#A1A8B6]">No Sprite-generated outputs yet.</p>
                <p className="mt-1 text-[11px] text-[#6B7280]">
                  Ask Briefcase to chart your Q4 spending or record a Morning Briefing.
                </p>
              </div>
            ) : (
              artifacts.map((art) => (
                <article
                  key={art.id}
                  className="enter-subtle hover-lift rounded-lg border border-[#232833] bg-[#161A22] p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {art.kind === "chart" ? (
                        <BarChart3 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : art.kind === "audio" ? (
                        <Volume2 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      ) : (
                        <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                      )}
                      <span className="truncate font-mono-tech text-[11px] text-[#F3F1EC]">
                        {art.name}
                      </span>
                    </div>
                    {art.box_file_id && (
                      <span className="font-mono-tech shrink-0 rounded bg-emerald-950/60 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        Box ✓
                      </span>
                    )}
                  </div>

                  {art.kind === "chart" && (
                    <button
                      type="button"
                      onClick={() => onInspectImage(`/api/artifacts/${encodeURIComponent(art.name)}`, art.name)}
                      className="pressable mt-2 block w-full overflow-hidden rounded-md border border-[#232833] bg-[#0B0D10]"
                    >
                      <img
                        src={`/api/artifacts/${encodeURIComponent(art.name)}`}
                        alt={art.name}
                        className="h-32 w-full object-contain"
                      />
                    </button>
                  )}

                  {art.kind === "audio" && (
                    <div className="mt-2">
                      <AudioBar
                        src={`/api/artifacts/${encodeURIComponent(art.name)}`}
                        accent="amber"
                        compact
                      />
                    </div>
                  )}

                  {(art.kind === "csv" || art.kind === "report") && (
                    <a
                      href={`/api/artifacts/${encodeURIComponent(art.name)}`}
                      download={art.name}
                      className="mt-2 inline-flex items-center gap-1 font-mono-tech text-[11px] text-emerald-400 hover:underline"
                    >
                      Download artifact
                    </a>
                  )}
                </article>
              ))
            )}
          </>
        )}
      </div>

      {/* Bottom Vault Action Controls */}
      <div className="space-y-2 border-t border-[#232833] p-3">
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              onUploadFile(f);
              e.target.value = "";
            }
          }}
        />
        <button
          type="button"
          disabled={!hasBox || busyAction !== null}
          onClick={() => fileInputRef.current?.click()}
          className="pressable flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#2A303D] bg-[#181C24] px-3 py-2 text-xs font-medium text-[#F3F1EC] hover:border-[#3A4356] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Upload className="h-3.5 w-3.5" />
          Upload File to Box /Inbox
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!hasBox || busyAction !== null}
            onClick={onSeedClean}
            className="pressable flex items-center justify-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-950/35 px-2.5 py-2 text-[11px] font-medium text-emerald-200 hover:bg-emerald-950/55 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Sparkles className="h-3 w-3 shrink-0" />
            {busyAction === "seed" ? "Seeding..." : "Seed Q4 Pack"}
          </button>

          <button
            type="button"
            disabled={!hasBox || busyAction !== null}
            onClick={onDropPoisoned}
            className="pressable flex items-center justify-center gap-1 rounded-lg border border-red-500/40 bg-red-950/35 px-2.5 py-2 text-[11px] font-medium text-red-200 hover:bg-red-950/60 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <ShieldAlert className="h-3 w-3 shrink-0" />
            {busyAction === "poison" ? "Testing..." : "Drop Poison PDF"}
          </button>
        </div>
      </div>
    </section>
  );
}
