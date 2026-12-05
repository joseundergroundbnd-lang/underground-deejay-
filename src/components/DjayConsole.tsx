import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Disc3,
  FastForward,
  FolderOpen,
  Headphones,
  Pause,
  Play,
  Rewind,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type {
  BeatFxType,
  BoothHardwareMode,
  ChannelMixerState,
  DeckId,
  DeckState,
  MixerState,
  TrackItem,
} from '../types/dj';
import { djAudioEngine } from '../audio/djAudioEngine';
import {
  calculateEffectiveBpm,
  formatTimestamp,
} from '../utils/djMath';
import {
  camelotToMusicalScale,
  computeMixCueMarkers,
} from '../utils/mixCoach';
import { RotaryKnob } from './RotaryKnob';
import { PioneerJogDeck } from './PioneerJogDeck';

interface DjayConsoleProps {
  hardwareMode: BoothHardwareMode;
  deckA: DeckState;
  deckB: DeckState;
  mixer: MixerState;
  vuLevels: { A: number; B: number; master: number };
  coachEnabled: boolean;
  compact?: boolean;
  onTogglePlay: (deckId: DeckId) => void;
  onPitchChange: (deckId: DeckId, pitchPercent: number) => void;
  onResetPitch: (deckId: DeckId) => void;
  onTogglePitchRange: (deckId: DeckId) => void;
  onPitchBend: (deckId: DeckId, deltaSec: number) => void;
  onTempBend?: (deckId: DeckId, bendPercent: number) => void;
  onSeek: (deckId: DeckId, targetSec: number) => void;
  onHotCue: (deckId: DeckId, slot: number) => void;
  onClearHotCue: (deckId: DeckId, slot: number) => void;
  onToggleLoop: (deckId: DeckId, beats: 4 | 8 | 16) => void;
  onSyncDeck: (deckId: DeckId) => void;
  onSetMasterDeck: (deckId: DeckId) => void;
  onUpdateChannel: (deckId: DeckId, patch: Partial<ChannelMixerState>) => void;
  onUpdateMixer: (patch: Partial<MixerState>) => void;
  onDropTrack: (deckId: DeckId, track: TrackItem) => void;
  onLoadLocalAudio: (deckId: DeckId, file: File) => void;
}

const VU_SEGMENTS = 12;

const TallVuLadder: React.FC<{ level: number; label: string; compact: boolean }> = ({
  level,
  label,
  compact,
}) => {
  const lit = Math.round(Math.max(0, Math.min(1, level)) * VU_SEGMENTS);
  return (
    <div
      className={`flex flex-col-reverse justify-between rounded bg-[#050608] px-0.5 py-1 ring-1 ring-white/8 ${
        compact ? 'h-[112px]' : 'h-[138px]'
      }`}
      aria-label={`VU ${label}`}
    >
      {Array.from({ length: VU_SEGMENTS }).map((_, i) => {
        const active = i < lit;
        const color =
          i >= 10 ? 'bg-red-500' : i >= 8 ? 'bg-amber-400' : 'bg-[#22C55E]';
        return (
          <span
            key={i}
            className={`w-1.5 rounded-[1px] transition-colors duration-75 ${
              compact ? 'h-[5px]' : 'h-[6px]'
            } ${active ? color : 'bg-white/10'}`}
          />
        );
      })}
    </div>
  );
};

interface OverviewWaveformStripProps {
  deck: DeckState;
  otherDeckId: DeckId;
  accentColor: string;
  mixOutSec: number;
  bassSwapSec: number;
  practiceLeadInSec: number;
  coachEnabled: boolean;
  compact: boolean;
  onSeek: (deckId: DeckId, targetSec: number) => void;
}

const OverviewWaveformStrip: React.FC<OverviewWaveformStripProps> = ({
  deck,
  otherDeckId,
  accentColor,
  mixOutSec,
  bassSwapSec,
  practiceLeadInSec,
  coachEnabled,
  compact,
  onSeek,
}) => {
  const duration = Math.max(1, deck.duration || 240);
  const progressPct = Math.max(0, Math.min(100, (deck.currentTime / duration) * 100));
  const mixOutPct = Math.max(8, Math.min(92, (mixOutSec / duration) * 100));
  const bassSwapPct = Math.max(mixOutPct + 3, Math.min(97, (bassSwapSec / duration) * 100));

  const peaks = useMemo(() => {
    const raw = djAudioEngine.getWaveformPeaks(deck.id);
    const bars: number[] = [];
    const targetCount = 56;
    const step = raw.length / targetCount;
    for (let i = 0; i < targetCount; i++) {
      const idx = Math.min(raw.length - 1, Math.floor(i * step));
      bars.push(raw[idx] ?? 0.35);
    }
    return bars;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deck.id, deck.track?.id]);

  const handleBarClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!deck.track) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(deck.id, Math.round(ratio * duration * 10) / 10);
  };

  return (
    <div className="mt-0.5 flex items-center gap-1.5">
      <div
        role="slider"
        tabIndex={0}
        aria-label={`Onda panorámica y línea de tiempo Deck ${deck.id}`}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(deck.currentTime)}
        onClick={handleBarClick}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') onSeek(deck.id, Math.min(duration, deck.currentTime + 5));
          if (e.key === 'ArrowLeft') onSeek(deck.id, Math.max(0, deck.currentTime - 5));
        }}
        className={`relative flex flex-1 cursor-pointer items-center gap-[1px] overflow-hidden rounded border border-white/10 bg-[#06070A] px-0.5 ${
          compact ? 'h-4' : 'h-5'
        }`}
      >
        {peaks.map((amp, idx) => {
          const barPct = (idx / peaks.length) * 100;
          const isPlayed = barPct <= progressPct;
          const isMixZone = coachEnabled && barPct >= mixOutPct && barPct <= bassSwapPct;
          return (
            <span
              key={idx}
              style={{
                height: `${Math.max(18, Math.round(amp * 92))}%`,
                backgroundColor: isMixZone
                  ? '#F59E0B'
                  : isPlayed
                    ? `${accentColor}66`
                    : accentColor,
              }}
              className="flex-1 rounded-[1px]"
            />
          );
        })}

        {coachEnabled && deck.track && (
          <>
            <div
              style={{ left: `${mixOutPct}%`, width: `${Math.max(2, bassSwapPct - mixOutPct)}%` }}
              className="pointer-events-none absolute inset-y-0 bg-[#F59E0B]/20"
            />
            <div
              data-testid={`soltar-marker-${deck.id}`}
              style={{ left: `${mixOutPct}%` }}
              className="pointer-events-none absolute inset-y-0 z-10 w-[2px] bg-[#F59E0B] shadow-[0_0_8px_#F59E0B]"
            />
          </>
        )}

        <div
          style={{ left: `${progressPct}%` }}
          className="pointer-events-none absolute inset-y-0 z-20 w-[2px] bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.9)]"
        />
      </div>

      {coachEnabled && deck.track && (
        <button
          type="button"
          title={`Saltar a 16 beats antes de la marca para soltar Deck ${otherDeckId}`}
          onClick={() => onSeek(deck.id, practiceLeadInSec)}
          className="shrink-0 cursor-pointer rounded bg-amber-500/15 px-1 py-0.5 font-mono text-[8px] font-bold tracking-wide text-amber-300 ring-1 ring-amber-400/40 hover:bg-amber-500/25"
        >
          ▼ {otherDeckId} {formatTimestamp(mixOutSec)}
        </button>
      )}
    </div>
  );
};

interface SpinningPlatterProps {
  deck: DeckState;
  accentColor: string;
  isDragOver: boolean;
  compact: boolean;
  onTogglePlay: (deckId: DeckId) => void;
}

const SpinningPlatter: React.FC<SpinningPlatterProps> = ({
  deck,
  accentColor,
  isDragOver,
  compact,
  onTogglePlay,
}) => {
  const discRef = useRef<HTMLDivElement | null>(null);
  const angleRef = useRef(0);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      if (deck.isPlaying && discRef.current) {
        const rpmBase = deck.rpm === 45 ? 45 : 33.33;
        const mult = 1 + deck.pitchPercent / 100;
        angleRef.current = (angleRef.current + (rpmBase / 60) * 360 * mult * dt) % 360;
        discRef.current.style.transform = `rotate(${angleRef.current.toFixed(2)}deg)`;
      }
      rafId = requestAnimationFrame(step);
    };

    if (deck.isPlaying) {
      rafId = requestAnimationFrame(step);
    }
    return () => cancelAnimationFrame(rafId);
  }, [deck.isPlaying, deck.rpm, deck.pitchPercent]);

  const platterSize = compact
    ? 'h-[112px] w-[112px] border-[3px]'
    : 'h-[146px] w-[146px] border-[4px] xl:h-[160px] xl:w-[160px]';
  const labelSize = compact ? 'h-10 w-10' : 'h-14 w-14';
  const armSize = compact ? 'h-24 w-9 -top-0.5 -right-1.5' : 'h-32 w-11 -top-1 -right-2';

  return (
    <div
      data-testid={`technics-platter-${deck.id}`}
      className="relative flex items-center justify-center"
    >
      <div
        className={`relative flex items-center justify-center rounded-full bg-[#0B0C0E] shadow-[0_10px_26px_rgba(0,0,0,0.88)] transition-all ${platterSize} ${
          isDragOver ? 'border-[#CCFF00] ring-2 ring-[#CCFF00]/40' : 'border-[#252932]'
        }`}
      >
        <div
          className="pointer-events-none absolute inset-0 rounded-full border-2 border-dashed border-neutral-400/45"
          style={{
            boxShadow: deck.isPlaying
              ? `inset 0 0 14px ${accentColor}38`
              : 'inset 0 0 8px rgba(0,0,0,0.9)',
          }}
        />

        <div
          ref={discRef}
          onPointerDown={(e) => {
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            if (!deck.track) return;
            e.preventDefault();
            onTogglePlay(deck.id);
          }}
          title={deck.track ? 'Toca para Play / Pause instantáneo en el plato' : 'Arrastra un tema aquí'}
          className="vinyl-grooves relative flex h-[90%] w-[90%] cursor-pointer touch-manipulation items-center justify-center rounded-full border border-white/10 will-change-transform"
        >
          <div
            className="absolute top-1.5 left-1/2 h-3 w-1 -translate-x-1/2 rounded-full"
            style={{ backgroundColor: accentColor }}
          />
          <div
            className={`neon-underground-ring relative flex items-center justify-center overflow-hidden rounded-full border-2 border-[#CCFF00]/85 bg-[#121218] p-0.5 ${labelSize}`}
          >
            <img
              src="/assets/aistudio/logounderatomico2_1b8749d2.jpeg"
              alt={`Slipmat Underground Deck ${deck.id}`}
              referrerPolicy="no-referrer"
              className="neon-underground-svg h-full w-full scale-105 rounded-full object-contain mix-blend-screen"
            />
            <span className="absolute h-2 w-2 rounded-full border border-neutral-400 bg-neutral-200 shadow" />
          </div>
        </div>

        {/* Classic Technics S-Shaped Brushed Tonearm */}
        <div aria-hidden="true" className={`pointer-events-none absolute ${armSize}`}>
          <div className="absolute top-0.5 right-0.5 flex h-6 w-6 items-center justify-center rounded-full border border-white/20 bg-gradient-to-br from-[#3b414d] to-[#14171d] shadow-md">
            <div className="h-2 w-2 rounded-full border border-white/25 bg-[#0e1014]" />
          </div>
          <svg
            viewBox="0 0 72 185"
            className="h-full w-full origin-[46px_22px] transition-transform duration-500 ease-out"
            style={{
              transform: deck.isPlaying ? 'rotate(18deg)' : 'rotate(2deg)',
            }}
          >
            <path
              d="M46 22 L46 78 C46 102, 28 118, 22 148"
              fill="none"
              stroke="#cbd1dc"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <rect
              x="14"
              y="144"
              width="11"
              height="22"
              rx="2"
              transform="rotate(14 20 155)"
              fill="#191c22"
              stroke={accentColor}
              strokeWidth="1.4"
            />
          </svg>
        </div>
      </div>
    </div>
  );
};

const PIONEER_PAD_COLORS = ['#22C55E', '#C084FC', '#F59E0B', '#EC4899'];

export const DjayConsole: React.FC<DjayConsoleProps> = ({
  hardwareMode,
  deckA,
  deckB,
  mixer,
  vuLevels,
  coachEnabled,
  compact = false,
  onTogglePlay,
  onPitchChange,
  onResetPitch,
  onTogglePitchRange,
  onPitchBend,
  onTempBend,
  onSeek,
  onHotCue,
  onClearHotCue,
  onToggleLoop,
  onSyncDeck,
  onSetMasterDeck,
  onUpdateChannel,
  onUpdateMixer,
  onDropTrack,
  onLoadLocalAudio,
}) => {
  const [dragDeck, setDragDeck] = useState<DeckId | null>(null);
  const [loopSteps, setLoopSteps] = useState<Record<DeckId, 4 | 8 | 16>>({ A: 4, B: 4 });
  const [activeBend, setActiveBend] = useState<Record<DeckId, -1 | 0 | 1>>({ A: 0, B: 0 });
  const bendPressRef = useRef<
    Record<DeckId, { active: boolean; holding: boolean; dir: -1 | 1; timer: number | null }>
  >({
    A: { active: false, holding: false, dir: 1, timer: null },
    B: { active: false, holding: false, dir: 1, timer: null },
  });
  const verticalWaveRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputA = useRef<HTMLInputElement | null>(null);
  const fileInputB = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const refMap = bendPressRef.current;
    return () => {
      (['A', 'B'] as DeckId[]).forEach((id) => {
        if (refMap[id].timer !== null) {
          window.clearTimeout(refMap[id].timer);
          refMap[id].timer = null;
        }
        if (refMap[id].holding) {
          onTempBend?.(id, 0);
        }
      });
    };
  }, [onTempBend]);

  const handleBendDown = (deckId: DeckId, dir: -1 | 1) => (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    djAudioEngine.warmUp();

    const state = bendPressRef.current[deckId];
    if (state.timer !== null) {
      window.clearTimeout(state.timer);
      state.timer = null;
    }
    state.active = true;
    state.holding = false;
    state.dir = dir;

    state.timer = window.setTimeout(() => {
      state.timer = null;
      if (!state.active) return;
      state.holding = true;
      setActiveBend((prev) => ({ ...prev, [deckId]: dir }));
      onTempBend?.(deckId, dir * 6);
    }, 140);
  };

  const handleBendEnd = (deckId: DeckId, isCancel = false) => () => {
    const state = bendPressRef.current[deckId];
    if (!state.active) return;

    if (state.timer !== null) {
      window.clearTimeout(state.timer);
      state.timer = null;
    }

    const wasHolding = state.holding;
    const dir = state.dir;
    state.active = false;
    state.holding = false;

    if (wasHolding) {
      setActiveBend((prev) => ({ ...prev, [deckId]: 0 }));
      onTempBend?.(deckId, 0);
    } else if (!isCancel) {
      // Quick tap: crisp ±45ms beat nudge (frenar o adelantar un golpe)
      onPitchBend(deckId, dir * 0.045);
    }
  };

  const isPioneer = hardwareMode === 'pioneer';

  const bpmA = deckA.track ? calculateEffectiveBpm(deckA.track.bpm, deckA.pitchPercent) : 0;
  const bpmB = deckB.track ? calculateEffectiveBpm(deckB.track.bpm, deckB.pitchPercent) : 0;

  const scaleA = deckA.track
    ? camelotToMusicalScale(deckA.track.camelotKey, deckA.track.musicalKey)
    : null;
  const scaleB = deckB.track
    ? camelotToMusicalScale(deckB.track.camelotKey, deckB.track.musicalKey)
    : null;

  const markersA = useMemo(
    () => computeMixCueMarkers(deckA.track, deckA.duration, bpmA || deckA.track?.bpm),
    [deckA.track, deckA.duration, bpmA]
  );
  const markersB = useMemo(
    () => computeMixCueMarkers(deckB.track, deckB.duration, bpmB || deckB.track?.bpm),
    [deckB.track, deckB.duration, bpmB]
  );

  // Exact djay PRO Continuous Vertical Parallel Dual Waveforms (spanning full top-to-crossfader center lane)
  useEffect(() => {
    const canvas = verticalWaveRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#050608';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.stroke();

    const drawVerticalLane = (
      deck: DeckState,
      otherId: DeckId,
      xLeft: number,
      laneWidth: number,
      color: string,
      mixOutSec: number,
      barSec: number
    ) => {
      if (!deck.track) return;
      const peaks = djAudioEngine.getWaveformPeaks(deck.id);
      const xCenter = xLeft + laneWidth / 2;
      const maxHalfWidth = laneWidth * 0.42;

      const visibleWindowSec = 12;
      const pxPerSec = h / visibleWindowSec;
      const visibleBars = 48;
      const rowHeight = h / visibleBars;
      const duration = Math.max(1, deck.duration || 240);

      for (let i = 0; i < visibleBars; i++) {
        const y = i * rowHeight;
        const secOffset = (i - visibleBars / 2) * (visibleWindowSec / visibleBars);
        const sampleSec = deck.currentTime + secOffset;
        if (sampleSec < 0 || sampleSec > duration) continue;

        const norm = (sampleSec / duration) % 1;
        const idx = Math.floor(norm * peaks.length) % peaks.length;
        const amp = (peaks[idx] ?? 0.3) * maxHalfWidth;
        const isPast = secOffset < 0;

        ctx.fillStyle = isPast ? `${color}55` : color;
        ctx.fillRect(xCenter - amp, y + 0.5, amp * 2, Math.max(2, rowHeight - 1.5));
      }

      const startBar = Math.max(0, Math.floor((deck.currentTime - visibleWindowSec / 2) / barSec));
      const endBar = Math.ceil((deck.currentTime + visibleWindowSec / 2) / barSec);
      ctx.font = 'bold 9px "JetBrains Mono", monospace';
      for (let b = startBar; b <= endBar; b++) {
        const barTime = b * barSec;
        const y = h / 2 + (barTime - deck.currentTime) * pxPerSec;
        if (y < 8 || y > h - 4) continue;
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(xLeft + 2, y, laneWidth - 4, 1);
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.fillText(String(b + 1), xLeft + 4, y - 2);
      }

      if (coachEnabled) {
        const markerY = h / 2 + (mixOutSec - deck.currentTime) * pxPerSec;
        if (markerY >= -4 && markerY <= h + 4) {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
          ctx.fillRect(xLeft + 1, markerY - 8, laneWidth - 2, 16);
          ctx.fillStyle = '#F59E0B';
          ctx.fillRect(xLeft + 1, markerY - 1.5, laneWidth - 2, 3);
          ctx.fillStyle = '#FEF3C7';
          ctx.font = 'bold 8px "JetBrains Mono", monospace';
          ctx.fillText(`SOLTAR ${otherId}`, xLeft + 4, markerY - 3);
        }
      }
    };

    drawVerticalLane(deckA, 'B', 0, w / 2, '#CCFF00', markersA.mixOutSec, markersA.barSec);
    drawVerticalLane(deckB, 'A', w / 2, w / 2, '#C084FC', markersB.mixOutSec, markersB.barSec);

    // Center Horizontal Red Playhead Line
    ctx.fillStyle = '#EF4444';
    ctx.fillRect(0, h / 2 - 1, w, 2);
  }, [deckA, deckB, markersA, markersB, coachEnabled]);

  const handleDropZoneOver = (deckId: DeckId) => (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (dragDeck !== deckId) setDragDeck(deckId);
  };

  const handleDropZoneLeave = (deckId: DeckId) => (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node) && dragDeck === deckId) {
      setDragDeck(null);
    }
  };

  const handleDropZoneDrop = (deckId: DeckId) => (e: React.DragEvent) => {
    e.preventDefault();
    setDragDeck(null);

    const file = e.dataTransfer.files?.[0];
    if (file && (file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|flac)$/i.test(file.name))) {
      onLoadLocalAudio(deckId, file);
      return;
    }

    const raw = e.dataTransfer.getData('application/x-underground-track');
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as TrackItem;
        onDropTrack(deckId, parsed);
      } catch {
        // ignore invalid payload
      }
    }
  };

  const stepLoopSize = (deckId: DeckId, dir: -1 | 1) => {
    const order: (4 | 8 | 16)[] = [4, 8, 16];
    const currentIdx = order.indexOf(loopSteps[deckId]);
    const nextIdx = Math.max(0, Math.min(order.length - 1, currentIdx + dir));
    const nextVal = order[nextIdx];
    setLoopSteps((prev) => ({ ...prev, [deckId]: nextVal }));
    const deck = deckId === 'A' ? deckA : deckB;
    if (deck.loopBeats > 0) {
      onToggleLoop(deckId, nextVal);
    }
  };

  const handleBeatJump = (deck: DeckState, direction: -1 | 1) => {
    if (!deck.track) return;
    const effBpm = calculateEffectiveBpm(deck.track.bpm, deck.pitchPercent) || 128;
    const jumpSec = (60 / effBpm) * 16;
    const target = Math.max(0, Math.min(deck.duration || 240, deck.currentTime + direction * jumpSec));
    onSeek(deck.id, Math.round(target * 10) / 10);
  };

  const knobSize = compact ? 22 : 28;
  const faderHeightClass = compact ? 'h-[104px]' : 'h-[126px]';
  const pitchHeightClass = compact ? 'h-[98px]' : 'h-[122px]';

  const renderTempoRail = (deck: DeckState, bpm: number, accent: string) => {
    const isZero = Math.abs(deck.pitchPercent) < 0.05;
    return (
      <div
        className={`flex flex-col items-center justify-between rounded-lg border border-white/8 bg-[#0B0D11] ${
          compact ? 'w-[46px] px-1 py-1.5 gap-1' : 'w-[54px] px-1.5 py-2 gap-1.5'
        }`}
      >
        <button
          type="button"
          data-testid={`sync-deck-${deck.id}`}
          aria-pressed={deck.syncEnabled}
          aria-label={`Sincronizar BPM Deck ${deck.id}`}
          disabled={!deckA.track || !deckB.track}
          onClick={() => onSyncDeck(deck.id)}
          className={`w-full cursor-pointer rounded border font-mono font-bold tracking-wider transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
            compact ? 'py-1 text-[8px]' : 'py-1 text-[9px]'
          } ${
            deck.syncEnabled
              ? 'border-[#CCFF00] bg-[#CCFF00] text-[#121218] shadow-[0_0_10px_rgba(204,255,0,0.45)]'
              : 'border-[#9D4EDD]/65 bg-[#241738] text-[#E9D5FF] hover:border-[#C084FC] hover:text-white'
          }`}
        >
          {isPioneer ? 'B.SYNC' : 'SYNC'}
        </button>

        <div className="text-center font-mono leading-tight tabular-nums">
          <div className={`${compact ? 'text-[10px]' : 'text-[11px]'} font-bold`} style={{ color: accent }}>
            {deck.track ? bpm.toFixed(1) : '---'}
          </div>
          <button
            type="button"
            aria-label={`Resetear pitch a 0% Deck ${deck.id}`}
            onClick={() => onResetPitch(deck.id)}
            title="Clic para volver a 0.0%"
            className={`cursor-pointer text-[8px] ${
              isZero ? 'text-neutral-500' : 'text-[#CCFF00] underline'
            }`}
          >
            {deck.pitchPercent >= 0 ? '+' : ''}
            {deck.pitchPercent.toFixed(1)}%
          </button>
        </div>

        <div className={`fader-scale-ticks relative flex w-6 items-center justify-center rounded ${pitchHeightClass}`}>
          <input
            type="range"
            aria-label={`Fader de pitch Deck ${deck.id}`}
            min={-deck.pitchRange}
            max={deck.pitchRange}
            step={0.1}
            value={deck.pitchPercent}
            onChange={(e) => onPitchChange(deck.id, parseFloat(e.target.value))}
            className={`dj-vfader w-6 ${pitchHeightClass}`}
          />
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            title="Toque: frenar un golpe · Mantener: frenar plato (-6%)"
            aria-label={`Frenar plato Deck ${deck.id}`}
            disabled={!deck.track}
            onPointerDown={handleBendDown(deck.id, -1)}
            onPointerUp={handleBendEnd(deck.id, false)}
            onPointerLeave={handleBendEnd(deck.id, true)}
            onPointerCancel={handleBendEnd(deck.id, true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onPitchBend(deck.id, -0.045);
              }
            }}
            className={`flex h-5 w-5 cursor-pointer touch-manipulation items-center justify-center rounded border font-mono text-[11px] font-bold transition-colors disabled:opacity-40 ${
              activeBend[deck.id] === -1
                ? 'border-amber-400 bg-amber-400 text-[#121218]'
                : 'border-white/15 bg-[#181B22] text-neutral-200 hover:border-amber-400/70 hover:text-white'
            }`}
          >
            −
          </button>
          <button
            type="button"
            aria-label={`Cambiar rango de pitch Deck ${deck.id}`}
            onClick={() => onTogglePitchRange(deck.id)}
            title={`Rango ±${deck.pitchRange}%`}
            className="cursor-pointer px-0.5 font-mono text-[7px] text-neutral-500 hover:text-neutral-200"
          >
            ±{deck.pitchRange}
          </button>
          <button
            type="button"
            title="Toque: adelantar un golpe · Mantener: acelerar plato (+6%)"
            aria-label={`Acelerar plato Deck ${deck.id}`}
            disabled={!deck.track}
            onPointerDown={handleBendDown(deck.id, 1)}
            onPointerUp={handleBendEnd(deck.id, false)}
            onPointerLeave={handleBendEnd(deck.id, true)}
            onPointerCancel={handleBendEnd(deck.id, true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onPitchBend(deck.id, 0.045);
              }
            }}
            className={`flex h-5 w-5 cursor-pointer touch-manipulation items-center justify-center rounded border font-mono text-[11px] font-bold transition-colors disabled:opacity-40 ${
              activeBend[deck.id] === 1
                ? 'border-[#CCFF00] bg-[#CCFF00] text-[#121218]'
                : 'border-white/15 bg-[#181B22] text-neutral-200 hover:border-[#CCFF00]/70 hover:text-white'
            }`}
          >
            +
          </button>
        </div>
      </div>
    );
  };

  /* djay PRO EQ column */
  const renderEqColumn = (deck: DeckState, ch: ChannelMixerState, accent: string) => (
    <div className="flex flex-col items-center justify-between gap-1 py-0.5">
      <button
        type="button"
        aria-label={`Establecer Deck ${deck.id} como Master`}
        onClick={() => onSetMasterDeck(deck.id)}
        className={`cursor-pointer rounded px-1 py-0.5 font-mono text-[8px] font-bold transition-colors ${
          deck.isMaster
            ? 'bg-[#CCFF00]/20 text-[#CCFF00]'
            : 'bg-white/5 text-neutral-400 hover:text-white'
        }`}
      >
        EQ{deck.id === 'A' ? '1' : '2'}
      </button>

      <RotaryKnob
        label={isPioneer ? 'HI' : 'HIGH'}
        value={ch.eqHigh}
        min={-1}
        max={1}
        defaultValue={0}
        accentColor={accent}
        size={knobSize}
        onChange={(v) => onUpdateChannel(deck.id, { eqHigh: v })}
      />
      <RotaryKnob
        label="MID"
        value={ch.eqMid}
        min={-1}
        max={1}
        defaultValue={0}
        accentColor={accent}
        size={knobSize}
        onChange={(v) => onUpdateChannel(deck.id, { eqMid: v })}
      />
      <RotaryKnob
        label="LOW"
        value={ch.eqLow}
        min={-1}
        max={1}
        defaultValue={0}
        accentColor={accent}
        size={knobSize}
        onChange={(v) => onUpdateChannel(deck.id, { eqLow: v })}
      />
    </div>
  );

  /* djay PRO Filter + Channel Volume Fader + Headphone Cue */
  const renderFilterAndVolumeColumn = (
    deckId: DeckId,
    ch: ChannelMixerState,
    accent: string
  ) => (
    <div className="flex flex-col items-center justify-between gap-1 py-0.5">
      <div className="flex items-center gap-1">
        <RotaryKnob
          label={isPioneer ? 'CLR' : 'FILTER'}
          value={ch.filter}
          min={-1}
          max={1}
          defaultValue={0}
          accentColor={ch.filter < 0 ? '#C084FC' : '#F97316'}
          size={compact ? 20 : 24}
          onChange={(v) => onUpdateChannel(deckId, { filter: v })}
        />
      </div>

      <div
        className={`fader-scale-ticks relative flex w-7 items-center justify-center rounded bg-[#080A0D]/80 ring-1 ring-white/8 ${faderHeightClass}`}
      >
        <input
          type="range"
          data-testid={`volume-fader-${deckId}`}
          aria-label={`Volumen Canal ${deckId}`}
          min={0}
          max={1}
          step={0.01}
          value={ch.volume}
          onChange={(e) => onUpdateChannel(deckId, { volume: parseFloat(e.target.value) })}
          className={`dj-vfader w-7 ${faderHeightClass}`}
        />
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-pressed={ch.cueActive}
          aria-label={`Preescucha Cue Canal ${deckId}`}
          onClick={() => onUpdateChannel(deckId, { cueActive: !ch.cueActive })}
          className={`inline-flex cursor-pointer items-center justify-center rounded border px-1 py-0.5 transition-colors ${
            ch.cueActive
              ? 'border-amber-400 bg-amber-400/20 text-amber-300'
              : 'border-white/12 bg-[#161920] text-neutral-400 hover:text-white'
          }`}
        >
          <Headphones className="h-2.5 w-2.5" aria-hidden="true" />
        </button>
        <span className="font-mono text-[8px] font-bold tabular-nums" style={{ color: accent }}>
          {Math.round(ch.volume * 100)}%
        </span>
      </div>
    </div>
  );

  /* Slim, crisp track Name + BPM + Scale + Audio Source readout tucked directly underneath each compact platter */
  const renderDeckUnderReadout = (
    deck: DeckState,
    effectiveBpm: number,
    scale: ReturnType<typeof camelotToMusicalScale> | null,
    accent: string,
    fileRef: React.RefObject<HTMLInputElement | null>
  ) => (
    <div
      data-testid={`deck-under-info-${deck.id}`}
      className={`mt-1 w-full max-w-[238px] rounded border border-white/10 bg-[#090B0F] text-center ${
        compact ? 'px-1.5 py-0.5' : 'px-2 py-1'
      }`}
    >
      <p className={`truncate font-bold text-white leading-tight ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
        {deck.track ? `${deck.track.title} · ${deck.track.artist}` : `Deck ${deck.id} vacío`}
      </p>
      <p className={`truncate font-mono leading-tight tabular-nums ${compact ? 'text-[9px]' : 'text-[10px]'}`}>
        <span className="font-bold" style={{ color: accent }}>
          {deck.track ? `${effectiveBpm.toFixed(1)} BPM` : '-- BPM'}
        </span>
        <span className="mx-1 text-neutral-600">·</span>
        <span className="text-neutral-200">
          {scale ? `${scale.shortKey} (${scale.spanishName} · ${scale.camelot})` : 'Escala --'}
        </span>
      </p>
      {deck.track && !compact && (
        <div className="mt-0.5 flex items-center justify-center">
          {deck.hasRealAudio ? (
            <span className="font-mono text-[8px] font-bold tracking-wide text-emerald-400">
              ● AUDIO ORIGINAL CARGADO
            </span>
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              title="Los enlaces de Mixcloud/YouTube no permiten descargar su audio; carga tu archivo MP3/WAV para escuchar la canción original"
              className="cursor-pointer font-mono text-[8px] font-semibold text-amber-300/90 underline-offset-2 hover:text-[#CCFF00] hover:underline"
            >
              BEAT PRÁCTICA · Cargar MP3 para audio real
            </button>
          )}
        </div>
      )}
    </div>
  );

  /* Exact djay PRO mirrored bottom transport strip (Play + Nudge -/+ on outer edge, 16 Beats jump next to crossfader) */
  const renderTransportStrip = (
    deck: DeckState,
    accent: string,
    fileRef: React.RefObject<HTMLInputElement | null>,
    mirrored: boolean
  ) => {
    const selectedBeats = loopSteps[deck.id];
    const loopActive = deck.loopBeats > 0;

    const triggerInstantPlay = (e: React.PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (!deck.track) return;
      e.preventDefault();
      djAudioEngine.warmUp();
      onTogglePlay(deck.id);
    };

    const triggerInstantCue = (e: React.PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (!deck.track) return;
      e.preventDefault();
      djAudioEngine.warmUp();
      onSeek(deck.id, 0);
    };

    const nudgeButtons = (
      <div
        className="flex items-center gap-0.5 rounded-md border border-white/12 bg-[#0C0E12] p-0.5"
        aria-label={`Ajuste fino de golpe Deck ${deck.id}`}
      >
        <button
          type="button"
          data-testid={`nudge-minus-${deck.id}`}
          title="Toque: frenar un golpe (-45ms) · Mantener: frenar plato (-6%)"
          aria-label={`Frenar golpe Deck ${deck.id}`}
          disabled={!deck.track}
          onPointerDown={handleBendDown(deck.id, -1)}
          onPointerUp={handleBendEnd(deck.id, false)}
          onPointerLeave={handleBendEnd(deck.id, true)}
          onPointerCancel={handleBendEnd(deck.id, true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onPitchBend(deck.id, -0.045);
            }
          }}
          className={`flex cursor-pointer touch-manipulation items-center justify-center rounded border font-mono font-extrabold transition-colors disabled:opacity-40 ${
            compact ? 'h-6 w-6 text-xs' : 'h-7 w-7 text-sm'
          } ${
            activeBend[deck.id] === -1
              ? 'border-amber-400 bg-amber-400 text-[#121218] shadow-[0_0_8px_rgba(245,158,11,0.5)]'
              : 'border-white/15 bg-[#161922] text-amber-300 hover:border-amber-400/70 hover:bg-amber-500/15'
          }`}
        >
          −
        </button>
        <button
          type="button"
          data-testid={`nudge-plus-${deck.id}`}
          title="Toque: adelantar un golpe (+45ms) · Mantener: acelerar plato (+6%)"
          aria-label={`Adelantar golpe Deck ${deck.id}`}
          disabled={!deck.track}
          onPointerDown={handleBendDown(deck.id, 1)}
          onPointerUp={handleBendEnd(deck.id, false)}
          onPointerLeave={handleBendEnd(deck.id, true)}
          onPointerCancel={handleBendEnd(deck.id, true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onPitchBend(deck.id, 0.045);
            }
          }}
          className={`flex cursor-pointer touch-manipulation items-center justify-center rounded border font-mono font-extrabold transition-colors disabled:opacity-40 ${
            compact ? 'h-6 w-6 text-xs' : 'h-7 w-7 text-sm'
          } ${
            activeBend[deck.id] === 1
              ? 'border-[#CCFF00] bg-[#CCFF00] text-[#121218] shadow-[0_0_8px_rgba(204,255,0,0.5)]'
              : 'border-white/15 bg-[#161922] text-[#CCFF00] hover:border-[#CCFF00]/70 hover:bg-[#CCFF00]/15'
          }`}
        >
          +
        </button>
      </div>
    );

    const playCueGroup = isPioneer ? (
      <div className={`flex items-center gap-1 ${mirrored ? 'flex-row-reverse' : ''}`}>
        <button
          type="button"
          aria-label={`Volver al inicio Deck ${deck.id}`}
          disabled={!deck.track}
          onPointerDown={triggerInstantCue}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSeek(deck.id, 0);
            }
          }}
          className={`flex cursor-pointer touch-manipulation items-center justify-center rounded-full border-2 border-amber-500/80 bg-[#15181F] font-mono font-extrabold text-amber-400 transition-all hover:border-amber-400 hover:bg-amber-500/15 active:scale-95 disabled:opacity-40 ${
            compact ? 'h-7 w-7 text-[8px]' : 'h-8 w-8 text-[9px]'
          }`}
        >
          CUE
        </button>
        <button
          type="button"
          data-testid={`play-deck-${deck.id}`}
          aria-label={deck.isPlaying ? `Pausar Deck ${deck.id}` : `Reproducir Deck ${deck.id}`}
          disabled={!deck.track}
          onPointerDown={triggerInstantPlay}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onTogglePlay(deck.id);
            }
          }}
          className={`flex cursor-pointer touch-manipulation items-center justify-center rounded-full border-2 transition-all active:scale-95 disabled:opacity-40 ${
            compact ? 'h-7 w-7' : 'h-8 w-8'
          } ${
            deck.isPlaying
              ? 'border-[#22C55E] bg-[#22C55E] text-[#07090B] shadow-[0_0_12px_rgba(34,197,94,0.5)]'
              : 'border-[#22C55E]/75 bg-[#15181F] text-[#22C55E] hover:border-[#22C55E]'
          }`}
        >
          {deck.isPlaying ? (
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Play className="ml-0.5 h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
        {nudgeButtons}
      </div>
    ) : (
      <div className={`flex items-center gap-1 ${mirrored ? 'flex-row-reverse' : ''}`}>
        <button
          type="button"
          data-testid={`play-deck-${deck.id}`}
          aria-label={deck.isPlaying ? `Pausar Deck ${deck.id}` : `Reproducir Deck ${deck.id}`}
          disabled={!deck.track}
          onPointerDown={triggerInstantPlay}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onTogglePlay(deck.id);
            }
          }}
          className={`inline-flex cursor-pointer touch-manipulation items-center justify-center gap-1 rounded-md border font-bold tracking-wider transition-all active:scale-95 disabled:opacity-40 ${
            compact ? 'h-7 min-w-[36px] px-1.5 text-[10px]' : 'h-8 min-w-[50px] px-2 text-[11px]'
          } ${
            deck.isPlaying
              ? 'border-[#22C55E] bg-[#22C55E] text-[#07090B] shadow-[0_0_10px_rgba(34,197,94,0.45)]'
              : 'border-[#22C55E]/70 bg-[#131915] text-[#22C55E] hover:border-[#22C55E] hover:text-white'
          }`}
        >
          {deck.isPlaying ? (
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span className="hidden xl:inline">{deck.isPlaying ? 'PAUSE' : 'PLAY'}</span>
        </button>

        <button
          type="button"
          aria-label={`Volver al inicio Deck ${deck.id}`}
          disabled={!deck.track}
          onPointerDown={triggerInstantCue}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSeek(deck.id, 0);
            }
          }}
          className={`inline-flex cursor-pointer touch-manipulation items-center gap-0.5 rounded-md border border-white/15 bg-[#15181F] px-1.5 font-mono text-[9px] font-semibold text-neutral-300 hover:border-white/35 hover:text-white active:scale-95 disabled:opacity-40 ${
            compact ? 'h-7' : 'h-8'
          }`}
        >
          <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
          CUE
        </button>
        {nudgeButtons}
      </div>
    );

    const loopGroup = (
      <div className="flex items-center rounded-md border border-white/12 bg-[#0C0E12] p-0.5">
        <button
          type="button"
          aria-label={`Reducir beats de loop Deck ${deck.id}`}
          onClick={() => stepLoopSize(deck.id, -1)}
          className="cursor-pointer rounded p-0.5 text-neutral-400 hover:text-white"
        >
          <ChevronLeft className="h-2.5 w-2.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-pressed={loopActive}
          aria-label={`Loop de ${selectedBeats} beats en Deck ${deck.id}`}
          disabled={!deck.track}
          onClick={() => onToggleLoop(deck.id, selectedBeats)}
          className={`cursor-pointer rounded px-1 py-0.5 font-mono text-[9px] font-bold transition-colors disabled:opacity-40 ${
            loopActive
              ? isPioneer
                ? 'bg-amber-400 text-[#121218]'
                : 'bg-[#CCFF00] text-[#121218]'
              : 'text-neutral-200 hover:text-white'
          }`}
        >
          {selectedBeats}
        </button>
        <button
          type="button"
          aria-label={`Aumentar beats de loop Deck ${deck.id}`}
          onClick={() => stepLoopSize(deck.id, 1)}
          className="cursor-pointer rounded p-0.5 text-neutral-400 hover:text-white"
        >
          <ChevronRight className="h-2.5 w-2.5" aria-hidden="true" />
        </button>
      </div>
    );

    const hotCueMp3Group = (
      <div className="flex items-center gap-0.5">
        {deck.hotCues.map((cueSec, idx) => {
          const isSet = cueSec !== null;
          const padColor = isPioneer ? PIONEER_PAD_COLORS[idx] : accent;
          return (
            <button
              key={idx}
              type="button"
              aria-label={
                isSet
                  ? `Saltar al Hot Cue ${idx + 1} en Deck ${deck.id}`
                  : `Guardar Hot Cue ${idx + 1} en Deck ${deck.id}`
              }
              disabled={!deck.track}
              onClick={() => onHotCue(deck.id, idx)}
              onContextMenu={(e) => {
                e.preventDefault();
                onClearHotCue(deck.id, idx);
              }}
              style={
                isSet
                  ? { borderColor: padColor, color: padColor, backgroundColor: `${padColor}22` }
                  : isPioneer
                    ? { borderColor: `${padColor}55` }
                    : undefined
              }
              className={`flex cursor-pointer items-center justify-center rounded border font-mono text-[9px] font-bold transition-colors disabled:opacity-40 ${
                compact ? 'h-6 w-[18px]' : 'h-6 w-5'
              } ${
                isSet
                  ? ''
                  : 'border-white/12 bg-[#14171D] text-neutral-300 hover:border-white/35 hover:text-white'
              }`}
            >
              {isPioneer ? String.fromCharCode(65 + idx) : idx + 1}
            </button>
          );
        })}

        <input
          ref={fileRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac"
          aria-label={`Cargar audio local en Deck ${deck.id}`}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onLoadLocalAudio(deck.id, file);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          title={`Cargar MP3/WAV local en Deck ${deck.id}`}
          aria-label={`Cargar MP3 o WAV local en Deck ${deck.id}`}
          onClick={() => fileRef.current?.click()}
          className="inline-flex h-6 cursor-pointer items-center gap-0.5 rounded border border-white/12 bg-[#14171D] px-1 text-[9px] font-medium text-neutral-300 hover:border-[#CCFF00]/60 hover:text-white"
        >
          <FolderOpen className="h-2.5 w-2.5 text-[#CCFF00]" aria-hidden="true" />
          <span className="hidden xl:inline">MP3</span>
        </button>
      </div>
    );

    const beatJumpGroup = (
      <div className="flex items-center rounded-md border border-white/12 bg-[#0C0E12] p-0.5">
        <button
          type="button"
          title="Retroceder 16 beats"
          aria-label={`Retroceder 16 beats Deck ${deck.id}`}
          disabled={!deck.track}
          onClick={() => handleBeatJump(deck, -1)}
          className="cursor-pointer rounded p-0.5 text-neutral-400 hover:text-white disabled:opacity-40"
        >
          <Rewind className="h-2.5 w-2.5" aria-hidden="true" />
        </button>
        <span className="px-0.5 font-mono text-[8px] text-neutral-500">16B</span>
        <button
          type="button"
          title="Avanzar 16 beats"
          aria-label={`Avanzar 16 beats Deck ${deck.id}`}
          disabled={!deck.track}
          onClick={() => handleBeatJump(deck, 1)}
          className="cursor-pointer rounded p-0.5 text-neutral-400 hover:text-white disabled:opacity-40"
        >
          <FastForward className="h-2.5 w-2.5" aria-hidden="true" />
        </button>
      </div>
    );

    return (
      <div
        className={`flex min-w-0 items-center justify-between ${
          compact ? 'gap-1' : 'gap-1.5'
        } ${mirrored ? 'flex-row-reverse' : 'flex-row'}`}
      >
        {playCueGroup}
        {loopGroup}
        {hotCueMp3Group}
        {beatJumpGroup}
      </div>
    );
  };

  const fxOptions: { id: BeatFxType; label: string }[] = [
    { id: 'echo', label: 'Echo' },
    { id: 'reverb', label: 'Rev' },
    { id: 'filter', label: 'Flt' },
    { id: 'flanger', label: 'Flg' },
  ];

  const centerColWidth = compact
    ? 'grid-cols-[1fr_118px_1fr]'
    : 'grid-cols-[1fr_144px_1fr] xl:grid-cols-[1fr_158px_1fr]';

  return (
    <div
      data-testid="dj-console"
      data-hardware-mode={hardwareMode}
      className={`${
        isPioneer ? 'pioneer-chassis border-white/18' : 'technics-chassis border-white/12'
      } overflow-hidden rounded-xl border transition-colors ${
        compact ? 'flex h-full w-full flex-col' : 'min-w-[820px] w-full'
      }`}
    >
      {/* MAIN DJAY PRO CONTINUOUS 3-COLUMN HORIZONTAL SHELL (LEFT WING | CONTINUOUS CENTER WAVEFORMS | RIGHT WING) */}
      <div className={`grid ${centerColWidth} flex-1 items-stretch`}>
        {/* ==================== LEFT WING (DECK A + MIXER 1) ==================== */}
        <div
          data-testid="technics-deck-A"
          onDragOver={handleDropZoneOver('A')}
          onDragLeave={handleDropZoneLeave('A')}
          onDrop={handleDropZoneDrop('A')}
          className="flex min-w-0 flex-col border-r border-white/10"
        >
          {/* Deck A Top Bar: Art + Title/Time/Scale + Overview Waveform */}
          <div className={`flex items-center gap-2 border-b border-white/10 bg-[#161620] ${compact ? 'px-2 py-1' : 'px-2.5 py-1.5'}`}>
            <div className={`neon-underground-ring flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-[#CCFF00]/80 bg-[#121218] p-0.5 ${compact ? 'h-8 w-8' : 'h-9 w-9'}`}>
              <img
                src="/assets/aistudio/logounderatomico2_1b8749d2.jpeg"
                alt="Deck A"
                referrerPolicy="no-referrer"
                className="neon-underground-svg h-full w-full rounded object-contain mix-blend-screen"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <div className="min-w-0 flex items-baseline gap-1.5">
                  <p className="truncate text-xs font-bold text-white">
                    {deckA.track?.title ?? 'Arrastra un tema al Deck A'}
                  </p>
                  <span className="hidden truncate text-[10px] text-neutral-400 sm:inline">
                    {deckA.track?.artist ?? ''}
                  </span>
                </div>
                <div className="flex shrink-0 items-baseline gap-2 font-mono text-[10px] tabular-nums">
                  <span className="text-neutral-300">{formatTimestamp(deckA.currentTime)}</span>
                  <span className="font-bold text-emerald-400">
                    {scaleA ? `${scaleA.shortKey} (${scaleA.camelot})` : '--'}
                  </span>
                </div>
              </div>
              <OverviewWaveformStrip
                deck={deckA}
                otherDeckId="B"
                accentColor="#CCFF00"
                mixOutSec={markersA.mixOutSec}
                bassSwapSec={markersA.bassSwapSec}
                practiceLeadInSec={markersA.practiceLeadInSec}
                coachEnabled={coachEnabled}
                compact={compact}
                onSeek={onSeek}
              />
            </div>
          </div>

          {/* Deck A Middle Row: [Pitch Rail] | [Compact Platter + Name/BPM/Scale] | [EQ1 | VU1 | FILTER+VOL1] */}
          <div className={`relative flex flex-1 items-center justify-between gap-1.5 ${compact ? 'px-1.5 py-1' : 'px-2 py-2'}`}>
            {dragDeck === 'A' && (
              <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#121218]/80 backdrop-blur-xs">
                <Disc3 className="h-8 w-8 animate-spin text-[#CCFF00]" aria-hidden="true" />
                <span className="mt-1 font-[Oswald] text-xs font-bold text-[#CCFF00]">
                  SOLTAR EN DECK A
                </span>
              </div>
            )}

            {/* Outer Left SYNC + Pitch Slider */}
            {renderTempoRail(deckA, bpmA, '#CCFF00')}

            {/* Left Compact Platter + Track Name / BPM / Scale directly underneath */}
            <div className="flex min-w-0 flex-1 flex-col items-center justify-center px-1">
              {isPioneer ? (
                <PioneerJogDeck
                  deck={deckA}
                  accentColor="#CCFF00"
                  isDragOver={dragDeck === 'A'}
                  compact={compact}
                  onTogglePlay={onTogglePlay}
                />
              ) : (
                <SpinningPlatter
                  deck={deckA}
                  accentColor="#CCFF00"
                  isDragOver={dragDeck === 'A'}
                  compact={compact}
                  onTogglePlay={onTogglePlay}
                />
              )}
              {renderDeckUnderReadout(deckA, bpmA, scaleA, '#CCFF00', fileInputA)}
            </div>

            {/* Inner Left Mixer Strip right beside the central vertical waveforms: EQ1 | VU1 | FILTER+VOL1 */}
            <div className="flex shrink-0 items-center gap-1 rounded-lg border border-white/8 bg-[#0B0D11]/90 px-1.5 py-1">
              {renderEqColumn(deckA, mixer.chA, '#CCFF00')}
              <TallVuLadder level={vuLevels.A} label="Canal A" compact={compact} />
              {renderFilterAndVolumeColumn('A', mixer.chA, '#CCFF00')}
            </div>
          </div>
        </div>

        {/* ==================== EXACT CENTER: CONTINUOUS VERTICAL PARALLEL WAVEFORMS ==================== */}
        <div
          data-testid="dj-mixer"
          className="relative flex flex-col bg-[#050608]"
        >
          {/* Subtle top deck 1 | 2 header overlay just like djay PRO */}
          <div className="flex items-center justify-between border-b border-white/10 bg-[#0B0D11] px-2 py-0.5 font-mono text-[9px]">
            <span className="font-bold text-[#CCFF00]">1</span>
            <span className="font-[Oswald] text-[9px] tracking-[0.14em] text-neutral-300">
              {isPioneer ? 'DJM-A9' : 'DJAY PRO'}
            </span>
            <span className="font-bold text-[#C084FC]">2</span>
          </div>

          <div className="relative flex-1 overflow-hidden">
            <canvas
              ref={verticalWaveRef}
              width={156}
              height={264}
              data-testid="dual-waveform-canvas"
              className="block h-full w-full"
            />
          </div>

          {/* Slim Master Volume Bar right above Crossfader */}
          <div className="flex items-center gap-1 border-t border-white/10 bg-[#0B0D11] px-1.5 py-0.5 font-mono text-[8px] text-neutral-400">
            <span>MST</span>
            <input
              type="range"
              aria-label="Volumen Master"
              min={0}
              max={1}
              step={0.01}
              value={mixer.masterVolume}
              onChange={(e) => onUpdateMixer({ masterVolume: parseFloat(e.target.value) })}
              className="h-1 flex-1 accent-[#CCFF00]"
            />
            <span className="tabular-nums text-neutral-300">
              {Math.round(mixer.masterVolume * 100)}%
            </span>
          </div>
        </div>

        {/* ==================== RIGHT WING (MIXER 2 + DECK B — EXACT MIRROR) ==================== */}
        <div
          data-testid="technics-deck-B"
          onDragOver={handleDropZoneOver('B')}
          onDragLeave={handleDropZoneLeave('B')}
          onDrop={handleDropZoneDrop('B')}
          className="flex min-w-0 flex-col border-l border-white/10"
        >
          {/* Deck B Top Bar: Mirrored (Scale/Time/Title + Overview Waveform + Art on far right) */}
          <div className={`flex items-center gap-2 border-b border-white/10 bg-[#161620] ${compact ? 'px-2 py-1' : 'px-2.5 py-1.5'}`}>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <div className="flex shrink-0 items-baseline gap-2 font-mono text-[10px] tabular-nums">
                  <span className="font-bold text-[#C084FC]">
                    {scaleB ? `${scaleB.shortKey} (${scaleB.camelot})` : '--'}
                  </span>
                  <span className="text-neutral-300">{formatTimestamp(deckB.currentTime)}</span>
                </div>
                <div className="min-w-0 flex items-baseline justify-end gap-1.5 text-right">
                  <span className="hidden truncate text-[10px] text-neutral-400 sm:inline">
                    {deckB.track?.artist ?? ''}
                  </span>
                  <p className="truncate text-xs font-bold text-white">
                    {deckB.track?.title ?? 'Arrastra un tema al Deck B'}
                  </p>
                </div>
              </div>
              <OverviewWaveformStrip
                deck={deckB}
                otherDeckId="A"
                accentColor="#C084FC"
                mixOutSec={markersB.mixOutSec}
                bassSwapSec={markersB.bassSwapSec}
                practiceLeadInSec={markersB.practiceLeadInSec}
                coachEnabled={coachEnabled}
                compact={compact}
                onSeek={onSeek}
              />
            </div>
            <div className={`neon-underground-ring flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-[#C084FC]/80 bg-[#121218] p-0.5 ${compact ? 'h-8 w-8' : 'h-9 w-9'}`}>
              <img
                src="/assets/aistudio/logounderatomico2_1b8749d2.jpeg"
                alt="Deck B"
                referrerPolicy="no-referrer"
                className="neon-underground-svg h-full w-full rounded object-contain mix-blend-screen"
              />
            </div>
          </div>

          {/* Deck B Middle Row (Exact Mirror): [FILTER+VOL2 | VU2 | EQ2] | [Compact Platter + Name/BPM/Scale] | [Pitch Rail] */}
          <div className={`relative flex flex-1 items-center justify-between gap-1.5 ${compact ? 'px-1.5 py-1' : 'px-2 py-2'}`}>
            {dragDeck === 'B' && (
              <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#121218]/80 backdrop-blur-xs">
                <Disc3 className="h-8 w-8 animate-spin text-[#C084FC]" aria-hidden="true" />
                <span className="mt-1 font-[Oswald] text-xs font-bold text-[#C084FC]">
                  SOLTAR EN DECK B
                </span>
              </div>
            )}

            {/* Inner Right Mixer Strip mirrored right beside the central vertical waveforms: FILTER+VOL2 | VU2 | EQ2 */}
            <div className="flex shrink-0 items-center gap-1 rounded-lg border border-white/8 bg-[#0B0D11]/90 px-1.5 py-1">
              {renderFilterAndVolumeColumn('B', mixer.chB, '#C084FC')}
              <TallVuLadder level={vuLevels.B} label="Canal B" compact={compact} />
              {renderEqColumn(deckB, mixer.chB, '#C084FC')}
            </div>

            {/* Right Compact Platter + Track Name / BPM / Scale directly underneath */}
            <div className="flex min-w-0 flex-1 flex-col items-center justify-center px-1">
              {isPioneer ? (
                <PioneerJogDeck
                  deck={deckB}
                  accentColor="#C084FC"
                  isDragOver={dragDeck === 'B'}
                  compact={compact}
                  onTogglePlay={onTogglePlay}
                />
              ) : (
                <SpinningPlatter
                  deck={deckB}
                  accentColor="#C084FC"
                  isDragOver={dragDeck === 'B'}
                  compact={compact}
                  onTogglePlay={onTogglePlay}
                />
              )}
              {renderDeckUnderReadout(deckB, bpmB, scaleB, '#C084FC', fileInputB)}
            </div>

            {/* Outer Right SYNC + Pitch Slider */}
            {renderTempoRail(deckB, bpmB, '#C084FC')}
          </div>
        </div>
      </div>

      {/* ==================== BOTTOM ROW: PLAY/CUE/LOOP/16B + CENTER CROSSFADER (EXACT SAME SCREEN!) ==================== */}
      <div
        className={`grid ${centerColWidth} items-center border-t border-white/10 bg-[#161620] ${
          compact ? 'px-2 py-1' : 'px-2.5 py-1.5'
        }`}
      >
        {/* Left Transport Strip (Play on far-left, 16B next to crossfader) */}
        <div className="pr-2">{renderTransportStrip(deckA, '#CCFF00', fileInputA, false)}</div>

        {/* Center Crossfader + Compact Beat FX */}
        <div className="flex flex-col items-center justify-center gap-0.5 px-1">
          <div className="flex w-full items-center gap-1.5">
            <span className="font-mono text-[9px] font-bold text-[#CCFF00]">A</span>
            <input
              type="range"
              data-testid="crossfader-slider"
              aria-label="Crossfader entre Deck A y Deck B"
              min={-1}
              max={1}
              step={0.01}
              value={mixer.crossfader}
              onChange={(e) => onUpdateMixer({ crossfader: parseFloat(e.target.value) })}
              className="dj-fader h-6 flex-1"
            />
            <span className="font-mono text-[9px] font-bold text-[#C084FC]">B</span>
          </div>

          <div className="flex w-full items-center justify-between gap-0.5">
            <div className="flex items-center gap-0.5">
              <Sparkles
                className={`h-2.5 w-2.5 ${isPioneer ? 'text-[#C084FC]' : 'text-[#CCFF00]'}`}
                aria-hidden="true"
              />
              {fxOptions.map((fx) => (
                <button
                  key={fx.id}
                  type="button"
                  onClick={() => onUpdateMixer({ fxType: fx.id })}
                  className={`cursor-pointer rounded px-1 text-[8px] font-medium ${
                    mixer.fxType === fx.id
                      ? isPioneer
                        ? 'bg-[#C084FC]/20 text-[#C084FC]'
                        : 'bg-[#CCFF00]/20 text-[#CCFF00]'
                      : 'text-neutral-500 hover:text-neutral-200'
                  }`}
                >
                  {fx.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-pressed={mixer.fxEnabled}
              onClick={() => onUpdateMixer({ fxEnabled: !mixer.fxEnabled })}
              className={`cursor-pointer rounded border px-1 font-mono text-[8px] font-bold ${
                mixer.fxEnabled
                  ? isPioneer
                    ? 'border-[#C084FC] bg-[#C084FC] text-[#07090B]'
                    : 'border-[#CCFF00] bg-[#CCFF00] text-[#121218]'
                  : 'border-white/15 bg-[#161920] text-neutral-400'
              }`}
            >
              FX
            </button>
          </div>
        </div>

        {/* Right Transport Strip (Exact Mirror: 16B next to crossfader, Play on far-right!) */}
        <div className="pl-2">{renderTransportStrip(deckB, '#C084FC', fileInputB, true)}</div>
      </div>
    </div>
  );
};
