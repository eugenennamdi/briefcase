import { useEffect, useRef, useState } from "react";
import { Pause, Play, Volume2 } from "lucide-react";

interface AudioBarProps {
  src: string;
  accent?: "emerald" | "amber";
  compact?: boolean;
}

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function AudioBar({ src, accent = "amber", compact = false }: AudioBarProps) {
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
    if (playing) {
      el.pause();
    } else {
      el.play().catch(() => {});
    }
  };

  const seek = (ratio: number) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    el.currentTime = Math.max(0, Math.min(duration, ratio * duration));
  };

  const pct = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;
  const barColor = accent === "emerald" ? "bg-emerald-400" : "bg-amber-400";
  const btnColor =
    accent === "emerald"
      ? "border-emerald-500/35 bg-emerald-950/50 text-emerald-300 hover:bg-emerald-950/80"
      : "border-amber-500/35 bg-amber-950/50 text-amber-300 hover:bg-amber-950/80";

  return (
    <div
      className={`flex items-center gap-2.5 rounded-lg border border-[#252B37] bg-[#0B0D10] ${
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
        className={`pressable flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${btnColor}`}
      >
        {playing ? (
          <Pause className="h-3 w-3 fill-current" />
        ) : (
          <Play className="ml-0.5 h-3 w-3 fill-current" />
        )}
      </button>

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
        className="relative h-1.5 flex-1 cursor-pointer overflow-hidden rounded-full bg-[#1E2430]"
      >
        <div
          className={`h-full rounded-full ${barColor}`}
          style={{ width: `${pct}%`, transition: "width 120ms linear" }}
        />
      </div>

      <span className="font-mono-tech shrink-0 text-[10px] text-[#8C94A4]">
        {fmt(current)} / {fmt(duration)}
      </span>
      <Volume2 className="hidden h-3 w-3 shrink-0 text-[#5A6273] sm:block" />
    </div>
  );
}
