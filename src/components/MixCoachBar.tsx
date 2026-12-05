import React from 'react';
import { GraduationCap, Play, RotateCcw, Sparkles, Zap } from 'lucide-react';
import type { DeckId, DeckState, MixerState } from '../types/dj';
import {
  computeMixCueMarkers,
  evaluateMixCoachStep,
} from '../utils/mixCoach';
import { calculateEffectiveBpm, formatTimestamp } from '../utils/djMath';

interface MixCoachBarProps {
  enabled: boolean;
  onToggleEnabled: () => void;
  deckA: DeckState;
  deckB: DeckState;
  mixer: MixerState;
  lastDropFeedback: { accuracy: number; label: string } | null;
  onJumpToPracticeMark: (outgoingDeck: DeckId) => void;
  onSyncDeck: (deckId: DeckId) => void;
  onReleaseIncomingDeck: (incomingDeck: DeckId) => void;
}

export const MixCoachBar: React.FC<MixCoachBarProps> = ({
  enabled,
  onToggleEnabled,
  deckA,
  deckB,
  mixer,
  lastDropFeedback,
  onJumpToPracticeMark,
  onSyncDeck,
  onReleaseIncomingDeck,
}) => {
  const advice = evaluateMixCoachStep(deckA, deckB, mixer);
  const outDeck = advice.outgoingDeck === 'A' ? deckA : deckB;
  const outBpm = outDeck.track
    ? calculateEffectiveBpm(outDeck.track.bpm, outDeck.pitchPercent)
    : 128;
  const markers = computeMixCueMarkers(outDeck.track, outDeck.duration, outBpm);

  if (!enabled) {
    return (
      <div className="flex items-center justify-between rounded-xl border border-[#9D4EDD]/30 bg-[#1B1B24] px-3.5 py-2 text-xs">
        <div className="flex items-center gap-2 text-neutral-300">
          <GraduationCap className="h-4 w-4 text-[#CCFF00]" aria-hidden="true" />
          <span>Modo Aprendiz oculto · Actívalo para ver dónde soltar cada tema y practicar paso a paso.</span>
        </div>
        <button
          type="button"
          onClick={onToggleEnabled}
          className="cursor-pointer rounded-md border border-[#CCFF00]/55 bg-[#CCFF00]/12 px-2.5 py-1 font-mono text-[11px] font-bold text-[#CCFF00] hover:bg-[#CCFF00]/22"
        >
          Activar Guía DJ
        </button>
      </div>
    );
  }

  const isUrgentDrop = advice.phase === 'drop_now';
  const isCountdown = advice.phase === 'wait_for_mark' && advice.beatsToDrop <= 16;

  return (
    <div
      data-testid="mix-coach-bar"
      className={`rounded-xl border px-3 py-1.5 transition-all ${
        isUrgentDrop
          ? 'border-[#F59E0B] bg-[#F59E0B]/15 shadow-[0_0_24px_rgba(245,158,11,0.22)]'
          : isCountdown
            ? 'border-[#CCFF00]/65 bg-[#CCFF00]/[0.08]'
            : 'border-[#9D4EDD]/35 bg-[#1B1B24]'
      }`}
    >
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        {/* Left: Step Badge + Plain-Spanish Coaching Message */}
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border font-mono text-[11px] font-extrabold ${
              isUrgentDrop
                ? 'animate-pulse border-[#F59E0B] bg-[#F59E0B] text-[#121218]'
                : 'border-[#9D4EDD]/60 bg-[#9D4EDD]/25 text-[#CCFF00]'
            }`}
          >
            {advice.stepNumber}/{advice.totalSteps}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="inline-flex items-center gap-1 font-mono text-[9px] font-bold tracking-wider text-[#C084FC]">
                <GraduationCap className="h-3 w-3 text-[#CCFF00]" aria-hidden="true" />
                GUÍA DE MEZCLA
              </span>
              <span className="font-mono text-[9px] text-amber-300">
                Marca SOLTAR {advice.incomingDeck}: {formatTimestamp(markers.mixOutSec)}
              </span>
              {lastDropFeedback && (
                <span className="font-mono text-[9px] font-bold text-[#CCFF00]">
                  · {lastDropFeedback.label}
                </span>
              )}
            </div>

            <p
              data-testid="mix-coach-headline"
              className={`text-xs font-bold leading-snug ${
                isUrgentDrop ? 'text-amber-300' : 'text-white'
              }`}
            >
              {advice.headline}
              <span className="ml-2 font-normal text-neutral-300">{advice.detail}</span>
            </p>
          </div>
        </div>

        {/* Right: Guided Instant Action Buttons */}
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {advice.phase === 'sync_needed' && (
            <button
              type="button"
              onClick={() => onSyncDeck(advice.incomingDeck)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#CCFF00] px-3 py-1.5 text-xs font-bold text-[#121218] transition-colors hover:bg-[#DCFF4D]"
            >
              <Zap className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Igualar BPM (SYNC {advice.incomingDeck})</span>
            </button>
          )}

          {isUrgentDrop && (
            <button
              type="button"
              data-testid="coach-release-now"
              onPointerDown={(e) => {
                if (e.button !== 0 && e.pointerType === 'mouse') return;
                e.preventDefault();
                onReleaseIncomingDeck(advice.incomingDeck);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onReleaseIncomingDeck(advice.incomingDeck);
                }
              }}
              className="inline-flex cursor-pointer touch-manipulation items-center gap-1.5 rounded-lg bg-[#F59E0B] px-3.5 py-1.5 text-xs font-extrabold text-[#121218] shadow-[0_0_16px_rgba(245,158,11,0.5)] transition-transform hover:scale-[1.02] active:scale-[0.98]"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>¡SOLTAR DECK {advice.incomingDeck} AHORA!</span>
            </button>
          )}

          <button
            type="button"
            data-testid="coach-jump-practice"
            disabled={!deckA.track || !deckB.track}
            onClick={() => onJumpToPracticeMark(advice.outgoingDeck)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#C084FC]/50 bg-[#9D4EDD]/15 px-3 py-1.5 text-xs font-semibold text-[#E9D5FF] transition-colors hover:bg-[#9D4EDD]/28 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[#CCFF00]" aria-hidden="true" />
            <span>Ir a 16 beats antes de la marca</span>
          </button>

          <button
            type="button"
            onClick={onToggleEnabled}
            className="cursor-pointer rounded-lg border border-white/12 px-2.5 py-1.5 font-mono text-[10px] text-neutral-300 hover:border-white/25 hover:text-white"
          >
            Ocultar
          </button>
        </div>
      </div>

      {/* Live Countdown Meter right before the SOLTAR mark */}
      {(isCountdown || isUrgentDrop) && (
        <div className="mt-2 flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-amber-300">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            {isUrgentDrop ? '¡AHORA!' : `${advice.beatsToDrop} BEATS`}
          </span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full transition-all duration-100 ${
                isUrgentDrop ? 'bg-[#F59E0B]' : 'bg-[#CCFF00]'
              }`}
              style={{ width: `${Math.round(advice.progressToDrop * 100)}%` }}
            />
          </div>
          <span className="font-mono text-[10px] tabular-nums text-neutral-300">
            {isUrgentDrop ? '0.0s' : `${advice.secondsToDrop.toFixed(1)}s`}
          </span>
        </div>
      )}
    </div>
  );
};
