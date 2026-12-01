import React from 'react';
import { Bookmark, Clock, ExternalLink, Trash2 } from 'lucide-react';
import type { CrateEntry, DeckId, MixSession, TrackItem } from '../types/dj';

interface CrateSectionProps {
  crate: CrateEntry[];
  history: MixSession[];
  activeSessionId: string;
  onLoadTrack: (deckId: DeckId, track: TrackItem) => void;
  onRemoveCrateTrack: (trackId: string) => void;
  onSelectSession: (session: MixSession) => void;
}

export const CrateSection: React.FC<CrateSectionProps> = ({
  crate,
  history,
  activeSessionId,
  onLoadTrack,
  onRemoveCrateTrack,
  onSelectSession,
}) => {
  return (
    <section
      id="crate"
      className="grid grid-cols-1 gap-6 lg:grid-cols-12"
    >
      {/* Saved Crate Tracks */}
      <div className="rounded-2xl border border-[#9D4EDD]/30 bg-[#1B1B24] p-5 lg:col-span-7">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Bookmark className="h-4 w-4 text-[#CCFF00]" aria-hidden="true" />
            <h2 className="font-[Oswald] text-xl font-bold tracking-tight text-white">
              MI CRATE DE VINILOS
            </h2>
          </div>
          <span className="font-mono text-xs tabular-nums text-[#C084FC]">
            {crate.length} {crate.length === 1 ? 'tema guardado' : 'temas guardados'}
          </span>
        </div>

        {crate.length === 0 ? (
          <div className="py-8 text-center">
            <p className="text-sm text-neutral-300">
              Aún no has guardado temas en tu Crate.
            </p>
            <p className="mt-1 text-xs text-neutral-400">
              Pulsa el icono de marcador en cualquier tema de la tracklist para guardarlo aquí entre sesiones.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-white/8">
            {crate.map(({ track, sessionTitle }) => (
              <li
                key={track.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white">
                    {track.title}
                  </p>
                  <p className="truncate text-xs text-neutral-400">
                    {track.artist} · {track.bpm} BPM · {track.camelotKey} · {sessionTitle}
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={`Cargar ${track.title} desde Mi Crate en Deck A`}
                    onClick={() => onLoadTrack('A', track)}
                    className="cursor-pointer rounded border border-white/15 bg-[#232330] px-2 py-1 font-mono text-[11px] font-semibold text-neutral-200 hover:border-[#CCFF00] hover:text-[#CCFF00]"
                  >
                    A
                  </button>
                  <button
                    type="button"
                    aria-label={`Cargar ${track.title} desde Mi Crate en Deck B`}
                    onClick={() => onLoadTrack('B', track)}
                    className="cursor-pointer rounded border border-white/15 bg-[#232330] px-2 py-1 font-mono text-[11px] font-semibold text-neutral-200 hover:border-[#C084FC] hover:text-[#C084FC]"
                  >
                    B
                  </button>
                  <a
                    href={track.links.spotify}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Abrir ${track.title} en Spotify`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded border border-white/10 text-neutral-400 hover:border-[#C084FC]/60 hover:text-white"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    aria-label={`Eliminar ${track.title} de Mi Crate`}
                    onClick={() => onRemoveCrateTrack(track.id)}
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-white/10 text-neutral-500 hover:border-red-500/40 hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Analyzed Sessions History */}
      <div className="rounded-2xl border border-[#9D4EDD]/30 bg-[#1B1B24] p-5 lg:col-span-5">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#C084FC]" aria-hidden="true" />
            <h2 className="font-[Oswald] text-xl font-bold tracking-tight text-white">
              SESIONES RECIENTES
            </h2>
          </div>
          <span className="font-mono text-xs tabular-nums text-[#C084FC]">
            {history.length} sets
          </span>
        </div>

        <ul className="mt-2 divide-y divide-white/8">
          {history.map((item) => {
            const isActive = item.id === activeSessionId;
            return (
              <li key={item.id} className="py-2.5">
                <button
                  type="button"
                  onClick={() => onSelectSession(item)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left transition-colors ${
                    isActive ? 'bg-[#9D4EDD]/18' : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate text-sm font-semibold ${
                        isActive ? 'text-[#CCFF00]' : 'text-white'
                      }`}
                    >
                      {item.title}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-neutral-400">
                      {item.djName} · {item.tracks.length} temas · {item.avgBpm} BPM
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-neutral-400">
                    {item.durationLabel}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
};
