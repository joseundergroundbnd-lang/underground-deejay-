import React, { useEffect, useState } from 'react';
import {
  Disc3,
  GraduationCap,
  ListMusic,
  Play,
  RotateCcw,
  SlidersHorizontal,
  X,
  Zap,
} from 'lucide-react';
import type {
  BoothHardwareMode,
  ChannelMixerState,
  DeckId,
  DeckState,
  MixerState,
  MixSession,
  TrackItem,
} from '../types/dj';
import { evaluateMixCoachStep, camelotToMusicalScale } from '../utils/mixCoach';
import { DjayConsole } from './DjayConsole';

interface HorizontalBoothModalProps {
  open: boolean;
  onClose: () => void;
  hardwareMode: BoothHardwareMode;
  onChangeHardwareMode: (mode: BoothHardwareMode) => void;
  session: MixSession;
  deckA: DeckState;
  deckB: DeckState;
  mixer: MixerState;
  vuLevels: { A: number; B: number; master: number };
  coachEnabled: boolean;
  onToggleCoach: () => void;
  onJumpToPracticeMark: (outgoingDeck: DeckId) => void;
  onPracticeTransition: (trackA: TrackItem, trackB: TrackItem) => void;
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
  onLoadTrack: (deckId: DeckId, track: TrackItem) => void;
  onLoadLocalAudio: (deckId: DeckId, file: File) => void;
}

/**
 * Full-screen Horizontal DJ Booth Overlay for iPhone, Android, and Desktop:
 * - Requests fullscreen + landscape orientation lock where supported (Android Chrome / PWAs).
 * - On iOS Safari / portrait phones where screen.orientation.lock is unavailable,
 *   automatically rotates the horizontal DJ console 90deg to fill 100dvh x 100dvw so
 *   both platters, vertical waveforms, EQ, volumes, crossfader, and PLAY buttons
 *   fit at the exact same height in landscape orientation!
 */
export const HorizontalBoothModal: React.FC<HorizontalBoothModalProps> = ({
  open,
  onClose,
  hardwareMode,
  onChangeHardwareMode,
  session,
  deckA,
  deckB,
  mixer,
  vuLevels,
  coachEnabled,
  onToggleCoach,
  onJumpToPracticeMark,
  onPracticeTransition,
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
  onLoadTrack,
  onLoadLocalAudio,
}) => {
  const [showTracksDrawer, setShowTracksDrawer] = useState(false);
  const [isPortraitViewport, setIsPortraitViewport] = useState(false);

  useEffect(() => {
    if (!open) return;

    const updateOrientation = () => {
      setIsPortraitViewport(window.innerHeight > window.innerWidth);
    };
    updateOrientation();
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);

    // Prevent background scrolling while in full-screen horizontal booth
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Best-effort Fullscreen + Landscape Lock on Android / Desktop browsers
    const enterLandscapeFullscreen = async () => {
      try {
        if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
        }
      } catch {
        // iOS Safari & embedded iframes may reject fullscreen; CSS landscape fallback handles it cleanly
      }
      try {
        const orient = screen.orientation as ScreenOrientation & {
          lock?: (orientation: string) => Promise<void>;
        };
        if (orient && typeof orient.lock === 'function') {
          await orient.lock('landscape');
        }
      } catch {
        // Ignore when unsupported
      }
    };
    void enterLandscapeFullscreen();

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
      window.removeEventListener('keydown', handleKey);
      try {
        const orient = screen.orientation as ScreenOrientation & { unlock?: () => void };
        if (orient && typeof orient.unlock === 'function') {
          orient.unlock();
        }
        if (document.fullscreenElement && document.exitFullscreen) {
          void document.exitFullscreen();
        }
      } catch {
        // Ignore
      }
    };
  }, [open, onClose]);

  if (!open) return null;

  const advice = evaluateMixCoachStep(deckA, deckB, mixer);

  // When held in portrait on iPhone/Android, rotate 90deg clockwise into true full-screen landscape
  const stageStyle: React.CSSProperties = isPortraitViewport
    ? {
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100dvh',
        height: '100dvw',
        transform: 'rotate(90deg) translateY(-100%)',
        transformOrigin: 'top left',
      }
    : {
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100dvh',
      };

  return (
    <div
      data-testid="horizontal-booth-overlay"
      data-rotated={isPortraitViewport ? 'true' : 'false'}
      role="dialog"
      aria-modal="true"
      aria-label="Cabina DJ en modo horizontal"
      className="fixed inset-0 z-50 bg-[#101016]"
    >
      <div
        style={stageStyle}
        className="flex flex-col justify-between overflow-hidden bg-[#101016] p-1.5 sm:p-2"
      >
        {/* Ultra-slim 30px Horizontal Booth Top Micro-Toolbar */}
        <div className="mb-1 flex shrink-0 items-center justify-between gap-2 rounded-lg border border-[#9D4EDD]/30 bg-[#1B1B24] px-2 py-1">
          <div className="flex items-center gap-2">
            <img
              src="/assets/aistudio/logounderatomico2_1b8749d2.jpeg"
              alt="Underground"
              className="neon-underground-svg h-5 w-5 rounded-full object-contain mix-blend-screen"
            />
            <div className="inline-flex items-center rounded border border-white/12 bg-[#121218] p-0.5 text-[10px]">
              <button
                type="button"
                onClick={() => onChangeHardwareMode('technics')}
                className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 font-bold ${
                  hardwareMode === 'technics'
                    ? 'bg-[#CCFF00] text-[#121218]'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                <Disc3 className="h-3 w-3" aria-hidden="true" />
                <span>Technics</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeHardwareMode('pioneer')}
                className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 font-bold ${
                  hardwareMode === 'pioneer'
                    ? 'bg-[#9D4EDD] text-white'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                <span>Pioneer</span>
              </button>
            </div>
          </div>

          {/* Inline 1-line Mix Coach status right in the toolbar */}
          <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
            <button
              type="button"
              onClick={onToggleCoach}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                coachEnabled
                  ? 'border-[#CCFF00]/50 bg-[#CCFF00]/14 text-[#CCFF00]'
                  : 'border-white/12 text-neutral-400'
              }`}
            >
              <GraduationCap className="h-3 w-3" aria-hidden="true" />
              <span>{coachEnabled ? `PASO ${advice.stepNumber}/4` : 'GUÍA OFF'}</span>
            </button>

            {coachEnabled && (
              <span
                className={`truncate text-[11px] font-semibold ${
                  advice.phase === 'drop_now' ? 'text-amber-300' : 'text-neutral-200'
                }`}
              >
                {advice.headline}
              </span>
            )}

            {coachEnabled && advice.phase === 'sync_needed' && (
              <button
                type="button"
                onClick={() => onSyncDeck(advice.incomingDeck)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded bg-[#CCFF00] px-2 py-0.5 text-[10px] font-bold text-[#121218]"
              >
                <Zap className="h-3 w-3" aria-hidden="true" />
                SYNC {advice.incomingDeck}
              </button>
            )}

            {coachEnabled && advice.phase === 'drop_now' && (
              <button
                type="button"
                onPointerDown={(e) => {
                  if (e.button !== 0 && e.pointerType === 'mouse') return;
                  e.preventDefault();
                  onTogglePlay(advice.incomingDeck);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onTogglePlay(advice.incomingDeck);
                  }
                }}
                className="inline-flex shrink-0 cursor-pointer touch-manipulation items-center gap-1 rounded bg-[#F59E0B] px-2 py-0.5 text-[10px] font-extrabold text-[#121218]"
              >
                <Play className="h-3 w-3" aria-hidden="true" />
                ¡SOLTAR {advice.incomingDeck}!
              </button>
            )}

            {coachEnabled && (
              <button
                type="button"
                onClick={() => onJumpToPracticeMark(advice.outgoingDeck)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-[#C084FC]/50 bg-[#9D4EDD]/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#E9D5FF]"
              >
                <RotateCcw className="h-2.5 w-2.5 text-[#CCFF00]" aria-hidden="true" />
                16B
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-testid="horizontal-tracks-toggle"
              onClick={() => setShowTracksDrawer((v) => !v)}
              className={`inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold ${
                showTracksDrawer
                  ? 'border-[#CCFF00] bg-[#CCFF00] text-[#121218]'
                  : 'border-white/15 bg-[#232330] text-neutral-200 hover:border-[#C084FC]/60'
              }`}
            >
              <ListMusic className="h-3 w-3" aria-hidden="true" />
              <span>Temas ({session.tracks.length})</span>
            </button>
            <button
              type="button"
              data-testid="close-horizontal-booth"
              aria-label="Salir de cabina horizontal"
              onClick={onClose}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-white/15 bg-[#161920] px-2 py-0.5 text-[10px] font-semibold text-neutral-300 hover:border-red-400/60 hover:text-white"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              <span>Salir</span>
            </button>
          </div>
        </div>

        {/* Full-Height Single-Screen Compact djay PRO Console */}
        <div className="relative min-h-0 flex-1">
          <DjayConsole
            hardwareMode={hardwareMode}
            deckA={deckA}
            deckB={deckB}
            mixer={mixer}
            vuLevels={vuLevels}
            coachEnabled={coachEnabled}
            compact
            onTogglePlay={onTogglePlay}
            onPitchChange={onPitchChange}
            onResetPitch={onResetPitch}
            onTogglePitchRange={onTogglePitchRange}
            onPitchBend={onPitchBend}
            onTempBend={onTempBend}
            onSeek={onSeek}
            onHotCue={onHotCue}
            onClearHotCue={onClearHotCue}
            onToggleLoop={onToggleLoop}
            onSyncDeck={onSyncDeck}
            onSetMasterDeck={onSetMasterDeck}
            onUpdateChannel={onUpdateChannel}
            onUpdateMixer={onUpdateMixer}
            onDropTrack={onLoadTrack}
            onLoadLocalAudio={onLoadLocalAudio}
          />

          {/* Quick Tracklist Slide-Over Drawer inside Horizontal Mode */}
          {showTracksDrawer && (
            <div className="absolute inset-y-0 right-0 z-30 flex w-[320px] max-w-[85%] flex-col rounded-l-xl border-l border-white/15 bg-[#0C0E13]/96 p-2.5 shadow-2xl backdrop-blur-md">
              <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5">
                <span className="font-[Oswald] text-xs font-bold tracking-wider text-white">
                  TRACKLIST · {session.title}
                </span>
                <button
                  type="button"
                  onClick={() => setShowTracksDrawer(false)}
                  className="cursor-pointer rounded p-0.5 text-neutral-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
                {session.tracks.map((track, idx) => {
                  const nextTrack = session.tracks[idx + 1];
                  const scale = camelotToMusicalScale(track.camelotKey, track.musicalKey);
                  return (
                    <div
                      key={track.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-[#12151C] px-2 py-1.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11px] font-semibold text-white">
                          {track.position}. {track.title}
                        </p>
                        <p className="truncate font-mono text-[9px] text-neutral-400">
                          {track.artist} · {track.bpm} BPM · {scale.shortKey} ({scale.camelot})
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onLoadTrack('A', track)}
                          className="cursor-pointer rounded border border-[#CCFF00]/45 bg-[#CCFF00]/14 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#CCFF00]"
                        >
                          A
                        </button>
                        <button
                          type="button"
                          onClick={() => onLoadTrack('B', track)}
                          className="cursor-pointer rounded border border-[#C084FC]/45 bg-[#9D4EDD]/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#C084FC]"
                        >
                          B
                        </button>
                        {nextTrack && (
                          <button
                            type="button"
                            title={`Practicar mezcla de ${track.title} a ${nextTrack.title}`}
                            onClick={() => {
                              onPracticeTransition(track, nextTrack);
                              setShowTracksDrawer(false);
                            }}
                            className="cursor-pointer rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-300"
                          >
                            Mix
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
