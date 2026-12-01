import React, { useState } from 'react';
import { Activity, Compass } from 'lucide-react';
import type { DeckId, MixSession, TrackItem } from '../types/dj';

interface SessionEnergyChartProps {
  session: MixSession;
  deckATrackId?: string;
  deckBTrackId?: string;
  onLoadTrack: (deckId: DeckId, track: TrackItem) => void;
}

const CAMELOT_WHEEL = [
  { code: '1A', key: 'Abm', rel: '1B · B' },
  { code: '2A', key: 'Ebm', rel: '2B · F#' },
  { code: '3A', key: 'Bbm', rel: '3B · Db' },
  { code: '4A', key: 'Fm', rel: '4B · Ab' },
  { code: '5A', key: 'Cm', rel: '5B · Eb' },
  { code: '6A', key: 'Gm', rel: '6B · Bb' },
  { code: '7A', key: 'Dm', rel: '7B · F' },
  { code: '8A', key: 'Am', rel: '8B · C' },
  { code: '9A', key: 'Em', rel: '9B · G' },
  { code: '10A', key: 'Bm', rel: '10B · D' },
  { code: '11A', key: 'F#m', rel: '11B · A' },
  { code: '12A', key: 'C#m', rel: '12B · E' },
];

export const SessionEnergyChart: React.FC<SessionEnergyChartProps> = ({
  session,
  deckATrackId,
  deckBTrackId,
  onLoadTrack,
}) => {
  const [showCamelot, setShowCamelot] = useState(false);

  if (session.tracks.length === 0) return null;

  const minBpm = Math.min(...session.tracks.map((t) => t.bpm));
  const maxBpm = Math.max(...session.tracks.map((t) => t.bpm));

  return (
    <div className="rounded-2xl border border-[#9D4EDD]/30 bg-[#1B1B24] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Activity className="h-4 w-4 text-[#CCFF00]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-white">
            Curva de energía y progresión de BPM
          </h3>
          <span className="font-mono text-xs tabular-nums text-[#C084FC]">
            {minBpm}–{maxBpm} BPM
          </span>
        </div>

        <button
          type="button"
          aria-expanded={showCamelot}
          onClick={() => setShowCamelot((prev) => !prev)}
          className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#9D4EDD]/40 bg-[#232330] px-3 py-1.5 text-xs font-medium text-neutral-200 transition-colors hover:border-[#CCFF00]/60 hover:text-white"
        >
          <Compass className="h-3.5 w-3.5 text-[#CCFF00]" aria-hidden="true" />
          {showCamelot ? 'Ocultar Rueda Camelot' : 'Guía armónica Camelot'}
        </button>
      </div>

      {/* Interactive Energy Bars */}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        {session.tracks.map((track) => {
          const onA = deckATrackId === track.id;
          const onB = deckBTrackId === track.id;
          const heightPct = Math.max(22, track.energy * 10);
          return (
            <button
              key={track.id}
              type="button"
              onClick={() => onLoadTrack(onA ? 'B' : 'A', track)}
              title={`Cargar ${track.artist} - ${track.title} (${track.bpm} BPM · ${track.camelotKey})`}
              className="group flex cursor-pointer flex-col items-stretch rounded-lg border border-white/10 bg-[#14141C] p-2 text-left transition-colors hover:border-[#CCFF00]/65"
            >
              <div className="mb-1 flex items-center justify-between font-mono text-[10px] tabular-nums text-neutral-400">
                <span>{track.bpm}</span>
                <span>E{track.energy}</span>
              </div>
              <div className="flex h-14 items-end justify-center">
                <div
                  style={{ height: `${heightPct}%` }}
                  className={`w-full rounded-sm transition-colors ${
                    onA
                      ? 'bg-gradient-to-t from-[#86b800] to-[#CCFF00]'
                      : onB
                        ? 'bg-gradient-to-t from-[#7E22CE] to-[#C084FC]'
                        : 'bg-gradient-to-t from-[#9D4EDD]/25 to-[#C084FC]/55 group-hover:from-[#9D4EDD]/70 group-hover:to-[#CCFF00]'
                  }`}
                />
              </div>
              <div className="mt-2 flex items-center justify-between font-mono text-[10px] tabular-nums text-neutral-400">
                <span>{track.timestamp}</span>
                <span className={onA ? 'text-[#CCFF00]' : onB ? 'text-[#C084FC]' : 'text-neutral-300'}>
                  {track.camelotKey}
                </span>
              </div>
              <span className="mt-0.5 truncate text-[11px] font-medium text-neutral-100">
                {track.artist}
              </span>
            </button>
          );
        })}
      </div>

      {/* Optional Camelot Harmonic Reference Panel */}
      {showCamelot && (
        <div className="mt-4 border-t border-white/10 pt-4">
          <p className="text-xs text-neutral-300">
            Mezcla armónica sin disonancias: combina temas en la misma clave, ±1 número (ej. 8A → 9A)
            o su relativa mayor/menor (8A ↔ 8B).
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {CAMELOT_WHEEL.map((item) => (
              <div
                key={item.code}
                className="flex items-center justify-between rounded-lg border border-white/10 bg-[#14141C] px-2.5 py-1.5 font-mono text-[11px]"
              >
                <span className="font-bold text-[#CCFF00]">{item.code}</span>
                <span className="text-neutral-200">{item.key}</span>
                <span className="text-[#C084FC]">{item.rel}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
