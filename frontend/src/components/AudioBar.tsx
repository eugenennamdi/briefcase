import { useEffect, useId, useRef, useState } from "react";
import { Pause, Play } from "@phosphor-icons/react";

interface AudioBarProps {
  src: string;
  label?: string;
  compact?: boolean;
  autoPlay?: boolean;
  onAutoPlayed?: () => void;
}

export const AUDIO_PLAY_EVENT = "briefcase-audio-play";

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
  const draggingRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const syncDuration = (el: HTMLAudioElement | null) => {
    if (!el) return;
    if (Number.isFinite(el.duration) && el.duration > 0) {
      setDuration(el.duration);
      return;
    }
    if (el.seekable && el.seekable.length > 0) {
      const end = el.seekable.end(el.seekable.length - 1);
      if (Number.isFinite(end) && end > 0) {
        setDuration(end);
      }
    }
  };

  // Reset UI timers if the audio source changes; preserve duration if metadata is already cached
  useEffect(() => {
    setPlaying(false);
    setCurrent(0);
    setAutoplayBlocked(false);
    setLoadError(false);
    autoPlayedSrcRef.current = null;
    const el = audioRef.current;
    if (el && el.readyState >= 1) {
      syncDuration(el);
    } else {
      setDuration(0);
    }
    return () => {
      if (el && !el.paused) el.pause();
    };
  }, [src]);

  // Pause this player automatically if another AudioBar or mic anywhere in the app starts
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

  // Unified autoPlay directly through THIS visible <audio> element (keeps button + seek bar 100% synced)
  useEffect(() => {
    if (!autoPlay || !audioRef.current || autoPlayedSrcRef.current === src) return;
    autoPlayedSrcRef.current = src;
    const el = audioRef.current;
    window.dispatchEvent(new CustomEvent(AUDIO_PLAY_EVENT, { detail: instanceId }));
    el.play()
      .then(() => {
        setPlaying(true);
        setAutoplayBlocked(false);
        onAutoPlayed?.();
      })
      .catch(() => {
        setAutoplayBlocked(true);
        onAutoPlayed?.();
      });
  }, [autoPlay, src, instanceId, onAutoPlayed]);

  const toggle = () => {
    const el = audioRef.current;
    if (!el || loadError) return;
    if (!el.paused) {
      el.pause();
      setPlaying(false);
    } else {
      setAutoplayBlocked(false);
      window.dispatchEvent(new CustomEvent(AUDIO_PLAY_EVENT, { detail: instanceId }));
      el.play()
        .then(() => {
          setPlaying(true);
          syncDuration(el);
        })
        .catch(() => setPlaying(false));
    }
  };

  const seekToRatio = (ratio: number) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    const next = Math.max(0, Math.min(duration, ratio * duration));
    el.currentTime = next;
    setCurrent(next);
  };

  const seekFromClientX = (target: HTMLElement, clientX: number) => {
    const rect = target.getBoundingClientRect();
    if (!rect.width) return;
    seekToRatio((clientX - rect.left) / rect.width);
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
          setAutoplayBlocked(false);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onError={() => {
          setPlaying(false);
          setLoadError(true);
        }}
        onLoadedMetadata={(e) => syncDuration(e.currentTarget)}
        onDurationChange={(e) => syncDuration(e.currentTarget)}
        onCanPlay={(e) => syncDuration(e.currentTarget)}
        onProgress={(e) => syncDuration(e.currentTarget)}
        onTimeUpdate={(e) => {
          syncDuration(e.currentTarget);
          setCurrent(e.currentTarget.currentTime || 0);
        }}
      />

      <button
        type="button"
        disabled={loadError}
        onClick={toggle}
        aria-label={playing ? "Pause audio" : "Play audio"}
        aria-pressed={playing}
        className="pressable flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-solid)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-40 sm:h-7 sm:w-7"
      >
        {playing ? (
          <Pause size={12} weight="fill" />
        ) : (
          <Play size={12} weight="fill" className="translate-x-[0.5px]" />
        )}
      </button>

      {loadError ? (
        <span className="flex-1 text-xs text-[var(--text-tertiary)]">Audio unavailable</span>
      ) : (
        <>
          {(label || autoplayBlocked) && (
            <span className="hidden shrink-0 text-xs font-medium text-[var(--text-primary)] sm:inline">
              {autoplayBlocked ? "Tap to listen" : label}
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
            onPointerDown={(e) => {
              draggingRef.current = true;
              e.currentTarget.setPointerCapture?.(e.pointerId);
              seekFromClientX(e.currentTarget, e.clientX);
            }}
            onPointerMove={(e) => {
              if (draggingRef.current) seekFromClientX(e.currentTarget, e.clientX);
            }}
            onPointerUp={() => {
              draggingRef.current = false;
            }}
            onPointerCancel={() => {
              draggingRef.current = false;
            }}
            onKeyDown={(e) => {
              if (!duration) return;
              if (e.key === "ArrowRight") {
                e.preventDefault();
                seekToRatio((current + 5) / duration);
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                seekToRatio((current - 5) / duration);
              } else if (e.key === "Home") {
                e.preventDefault();
                seekToRatio(0);
              } else if (e.key === "End") {
                e.preventDefault();
                seekToRatio(1);
              }
            }}
            className="group relative flex h-8 min-w-[72px] flex-1 cursor-pointer touch-none items-center sm:h-7"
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
        </>
      )}
    </div>
  );
}
