import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "@phosphor-icons/react";

interface AudioBarProps {
  src: string;
  label?: string;
  compact?: boolean;
}

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function AudioBar({ src, label, compact = false }: AudioBarProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    setPlaying(false);
    setCurrent(0);
    setDuration(0);
  }, [src]);

  const toggle = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) el.pause();
    else el.play().catch(() => {});
  };

  const seek = (ratio: number) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    el.currentTime = Math.max(0, Math.min(duration, ratio * duration));
  };

  const pct = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;

  return (
    <div
      className={`flex items-center gap-3 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${
        compact ? "px-2.5 py-1.5" : "px-3 py-2"
      }`}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime || 0)}
      />

      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause audio" : "Play audio"}
        className="pressable flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-solid)] text-white hover:bg-[var(--accent-hover)]"
      >
        {playing ? (
          <Pause size={12} weight="fill" />
        ) : (
          <Play size={12} weight="fill" className="translate-x-[0.5px]" />
        )}
      </button>

      {label && (
        <span className="hidden shrink-0 text-xs font-medium text-[var(--text-primary)] sm:inline">
          {label}
        </span>
      )}

      {/* Subtle Apple Voice Memos equalizer while playing */}
      {playing && (
        <div className="flex h-3.5 items-end gap-[2px]" aria-hidden="true">
          {[0, 140, 280, 90].map((delay, i) => (
            <span
              key={i}
              className="eq-bar h-full w-[2px] rounded-full bg-[var(--accent-solid)]"
              style={{ animationDelay: `${delay}ms` }}
            />
          ))}
        </div>
      )}

      <div
        role="slider"
        tabIndex={0}
        aria-label="Seek audio"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(current)}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          seek((e.clientX - rect.left) / rect.width);
        }}
        className="relative h-1.5 min-w-[72px] flex-1 cursor-pointer overflow-hidden rounded-full bg-[var(--border-strong)]"
      >
        <div
          className="h-full rounded-full bg-[var(--accent-solid)]"
          style={{ width: `${pct}%`, transition: "width 120ms linear" }}
        />
      </div>

      <span className="font-mono-num shrink-0 pr-1 text-[11px] text-[var(--text-secondary)]">
        {fmt(current)} / {fmt(duration)}
      </span>
    </div>
  );
}
