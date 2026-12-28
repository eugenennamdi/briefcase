import { useEffect, useId, useRef, useState } from "react";
import { Pause, Play } from "@phosphor-icons/react";

interface AudioBarProps {
  src: string;
  label?: string;
  compact?: boolean;
  autoPlay?: boolean;
  onAutoPlayed?: () => void;
}

const AUDIO_PLAY_EVENT = "briefcase-audio-play";

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function AudioBar({
  src,
  label,
  compact = false,
  autoPlay = false,
  onAutoPlayed,
}: AudioBarProps) {
  const instanceId = useId();
  const audioRef = useRef<HTMLAudioElement>(null);
  const autoPlayedSrcRef = useRef<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);

  // Reset UI timers if the audio source changes
  useEffect(() => {
    setPlaying(false);
    setCurrent(0);
    setDuration(0);
    autoPlayedSrcRef.current = null;
  }, [src]);

  // Pause this player automatically if another AudioBar anywhere in the app starts playing
  useEffect(() => {
    const onOtherPlay = (e: Event) => {
      const otherId = (e as CustomEvent<string>).detail;
      if (otherId !== instanceId && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
    };
    window.addEventListener(AUDIO_PLAY_EVENT, onOtherPlay);
    return () => window.removeEventListener(AUDIO_PLAY_EVENT, onOtherPlay);
  }, [instanceId]);

  // Unified autoPlay directly through THIS visible <audio> element (keeps button + seek bar 100% synced!)
  useEffect(() => {
    if (!autoPlay || !audioRef.current || autoPlayedSrcRef.current === src) return;
    autoPlayedSrcRef.current = src;
    const el = audioRef.current;
    window.dispatchEvent(new CustomEvent(AUDIO_PLAY_EVENT, { detail: instanceId }));
    el.play()
      .then(() => {
        setPlaying(true);
        onAutoPlayed?.();
      })
      .catch(() => {
        // Browser blocked autoplay without recent gesture; user can tap Play cleanly
        onAutoPlayed?.();
      });
  }, [autoPlay, src, instanceId, onAutoPlayed]);

  const toggle = () => {
    const el = audioRef.current;
    if (!el) return;
    if (!el.paused) {
      el.pause();
      setPlaying(false);
    } else {
      window.dispatchEvent(new CustomEvent(AUDIO_PLAY_EVENT, { detail: instanceId }));
      el.play()
        .then(() => setPlaying(true))
        .catch(() => setPlaying(false));
    }
  };

  const syncDuration = (el: HTMLAudioElement) => {
    if (Number.isFinite(el.duration) && el.duration > 0) {
      setDuration(el.duration);
    }
  };

  const seekToRatio = (ratio: number) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    const next = Math.max(0, Math.min(duration, ratio * duration));
    el.currentTime = next;
    setCurrent(next);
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
        onPlay={() => {
          window.dispatchEvent(new CustomEvent(AUDIO_PLAY_EVENT, { detail: instanceId }));
          setPlaying(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onLoadedMetadata={(e) => syncDuration(e.currentTarget)}
        onDurationChange={(e) => syncDuration(e.currentTarget)}
        onCanPlay={(e) => syncDuration(e.currentTarget)}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime || 0)}
      />

      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause audio" : "Play audio"}
        aria-pressed={playing}
        className="pressable flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent-solid)] text-white hover:bg-[var(--accent-hover)] sm:h-7 sm:w-7"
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

      {/* Reactive Apple Voice Memos equalizer while playing */}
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
          seekToRatio((e.clientX - rect.left) / rect.width);
        }}
        onKeyDown={(e) => {
          if (!duration) return;
          if (e.key === "ArrowRight") {
            e.preventDefault();
            seekToRatio((current + 5) / duration);
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            seekToRatio((current - 5) / duration);
          }
        }}
        className="group relative flex h-7 min-w-[72px] flex-1 cursor-pointer items-center"
      >
        <div className="h-[3px] w-full overflow-hidden rounded-full bg-[var(--border-strong)]">
          <div
            className="h-full rounded-full bg-[var(--accent-solid)]"
            style={{ width: `${pct}%`, transition: "width 120ms linear" }}
          />
        </div>
      </div>

      <span className="font-mono-num shrink-0 pr-1 text-[11px] text-[var(--text-secondary)]">
        {fmt(current)} / {fmt(duration)}
      </span>
    </div>
  );
}
