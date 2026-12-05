import React, { useEffect, useRef, useState } from 'react';
import type { DeckId, DeckState } from '../types/dj';
import { calculateEffectiveBpm, formatTimestamp } from '../utils/djMath';

interface PioneerJogDeckProps {
  deck: DeckState;
  accentColor: string;
  isDragOver: boolean;
  compact?: boolean;
  onTogglePlay: (deckId: DeckId) => void;
}

export const PioneerJogDeck: React.FC<PioneerJogDeckProps> = ({
  deck,
  accentColor,
  isDragOver,
  compact = false,
  onTogglePlay,
}) => {
  const [vinylMode, setVinylMode] = useState(true);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const angleRef = useRef(0);

  const effectiveBpm = deck.track
    ? calculateEffectiveBpm(deck.track.bpm, deck.pitchPercent)
    : 0;
  const remainingSec = Math.max(0, (deck.duration || 240) - deck.currentTime);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      if (deck.isPlaying && ringRef.current) {
        const mult = 1 + deck.pitchPercent / 100;
        angleRef.current = (angleRef.current + (33.33 / 60) * 360 * mult * dt) % 360;
        ringRef.current.style.transform = `rotate(${angleRef.current.toFixed(2)}deg)`;
      }
      rafId = requestAnimationFrame(step);
    };

    if (deck.isPlaying) {
      rafId = requestAnimationFrame(step);
    }
    return () => cancelAnimationFrame(rafId);
  }, [deck.isPlaying, deck.pitchPercent]);

  const wheelSizeClass = compact
    ? 'h-[112px] w-[112px] p-[5px]'
    : 'h-[146px] w-[146px] p-[6px] xl:h-[158px] xl:w-[158px]';
  const lcdSizeClass = compact
    ? 'h-[62px] w-[62px]'
    : 'h-[78px] w-[78px] xl:h-[84px] xl:w-[84px]';

  return (
    <div
      data-testid={`pioneer-jog-${deck.id}`}
      className="flex flex-col items-center justify-center gap-1"
    >
      {/* Top CDJ-3000 Micro Strip */}
      <div className="flex w-full max-w-[170px] items-center justify-between gap-1 font-mono text-[8px]">
        <span className="tracking-wider text-neutral-400">
          CDJ-3000 <span className="text-white/80">{deck.id}</span>
        </span>
        <button
          type="button"
          aria-pressed={vinylMode}
          aria-label={`Modo Vinyl Jog Deck ${deck.id}`}
          onClick={() => setVinylMode((v) => !v)}
          className={`cursor-pointer rounded border px-1 py-0.5 text-[8px] font-bold tracking-wider transition-colors ${
            vinylMode
              ? 'border-[#C084FC] bg-[#9D4EDD]/20 text-[#C084FC]'
              : 'border-white/15 bg-[#14171D] text-neutral-400 hover:text-white'
          }`}
        >
          {vinylMode ? 'VINYL' : 'CDJ'}
        </button>
      </div>

      {/* Machined Aluminum Knurled CDJ-3000 Jog Wheel */}
      <div
        className={`pioneer-jog-rim relative flex items-center justify-center rounded-full transition-all ${wheelSizeClass} ${
          isDragOver ? 'ring-2 ring-[#CCFF00]' : 'ring-1 ring-white/15'
        }`}
      >
        {/* Illuminated LED Jog Ring */}
        <div
          className="relative flex h-full w-full items-center justify-center rounded-full p-[2.5px] transition-shadow duration-300"
          style={{
            background: deck.isPlaying
              ? `conic-gradient(from 0deg, ${accentColor}, #ffffff 18%, ${accentColor}88 55%, #ffffff 78%, ${accentColor})`
              : 'linear-gradient(145deg, rgba(255,255,255,0.22), rgba(255,255,255,0.05))',
            boxShadow: deck.isPlaying
              ? `0 0 16px ${accentColor}55, inset 0 0 8px ${accentColor}44`
              : 'inset 0 0 10px rgba(0,0,0,0.85)',
          }}
        >
          {/* Touch-Sensitive Brushed Jog Top Plate */}
          <div
            onPointerDown={(e) => {
              if (e.button !== 0 && e.pointerType === 'mouse') return;
              if (!deck.track) return;
              e.preventDefault();
              onTogglePlay(deck.id);
            }}
            title={
              deck.track
                ? 'Toca el Jog CDJ-3000 para Play / Pause instantáneo'
                : 'Arrastra un tema al CDJ-3000'
            }
            className="pioneer-jog-platter relative flex h-full w-full cursor-pointer touch-manipulation items-center justify-center rounded-full border border-white/12"
          >
            {/* Rotating Playhead Marker Ring */}
            <div
              ref={ringRef}
              className="pointer-events-none absolute inset-1.5 rounded-full will-change-transform"
            >
              <span
                className="absolute top-0 left-1/2 h-2.5 w-1 -translate-x-1/2 rounded-full shadow"
                style={{
                  backgroundColor: deck.isPlaying ? accentColor : '#f3f4f6',
                  boxShadow: deck.isPlaying ? `0 0 8px ${accentColor}` : undefined,
                }}
              />
            </div>

            {/* CDJ-3000 Center Circular On-Jog LCD Screen */}
            <div
              className={`relative flex flex-col items-center justify-center overflow-hidden rounded-full border border-[#2a303c] bg-[#06080B] px-1 text-center shadow-[inset_0_0_14px_rgba(0,0,0,0.95)] ${lcdSizeClass}`}
            >
              <img
                src="/assets/aistudio/logounderatomico2_1b8749d2.jpeg"
                alt={`CDJ-3000 Display Deck ${deck.id}`}
                referrerPolicy="no-referrer"
                className="neon-underground-svg pointer-events-none absolute h-12 w-12 rounded-full object-contain opacity-25 mix-blend-screen"
              />
              <span className="relative z-10 font-mono text-[7px] font-bold tracking-wider text-neutral-400">
                {deck.isPlaying ? 'ON AIR' : 'CUE'}
              </span>
              <div
                className={`relative z-10 font-mono leading-none font-bold tabular-nums ${
                  compact ? 'text-xs' : 'text-sm'
                }`}
                style={{ color: accentColor }}
              >
                {deck.track ? effectiveBpm.toFixed(1) : '---'}
              </div>
              <div className="relative z-10 mt-0.5 font-mono text-[8px] tabular-nums text-neutral-300">
                {deck.track?.camelotKey ?? '--'} · -{formatTimestamp(remainingSec)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
