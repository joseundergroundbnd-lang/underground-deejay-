import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  GraduationCap,
  GripVertical,
  Loader2,
  Search,
} from 'lucide-react';
import type { DeckId, MixSession, TrackItem } from '../types/dj';
import {
  generateCueSheet,
  generateTimestampText,
  getHarmonicCompatibility,
} from '../utils/djMath';
import { camelotToMusicalScale } from '../utils/mixCoach';

interface TracklistTableProps {
  session: MixSession;
  isLoading: boolean;
  deckATrack: TrackItem | null;
  deckBTrack: TrackItem | null;
  savedTrackIds: Set<string>;
  onLoadTrack: (deckId: DeckId, track: TrackItem) => void;
  onPracticeTransition: (trackA: TrackItem, trackB: TrackItem) => void;
  onToggleSaveTrack: (track: TrackItem) => void;
  onSaveSessionToCloud?: () => void;
  isSavingCloud?: boolean;
  isCloudLoggedIn?: boolean;
}

export const TracklistTable: React.FC<TracklistTableProps> = ({
  session,
  isLoading,
  deckATrack,
  deckBTrack,
  savedTrackIds,
  onLoadTrack,
  onPracticeTransition,
  onToggleSaveTrack,
  onSaveSessionToCloud,
  isSavingCloud = false,
  isCloudLoggedIn = false,
}) => {
  const [query, setQuery] = useState('');
  const [onlyHarmonic, setOnlyHarmonic] = useState(false);
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const [cueFeedback, setCueFeedback] = useState(false);

  const filteredTracks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return session.tracks.filter((track) => {
      if (q) {
        const hay = `${track.artist} ${track.title} ${track.genre} ${track.label ?? ''} ${track.camelotKey}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (onlyHarmonic && deckATrack) {
        return getHarmonicCompatibility(deckATrack.camelotKey, track.camelotKey).compatible;
      }
      return true;
    });
  }, [session.tracks, query, onlyHarmonic, deckATrack]);

  const handleCopyTracklist = async () => {
    const text = generateTimestampText(session.title, session.tracks);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback when clipboard permissions are restricted
    }
    setCopiedFeedback(true);
    window.setTimeout(() => setCopiedFeedback(false), 2200);
  };

  const handleDownloadCue = () => {
    const fileName = session.uploadedFileName || `${session.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.mp3`;
    const cueContent = generateCueSheet(session.title, session.djName, fileName, session.tracks);
    const blob = new Blob([cueContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName.replace(/\.[^/.]+$/, '')}.cue`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setCueFeedback(true);
    window.setTimeout(() => setCueFeedback(false), 2200);
  };

  const handleDragStart = (e: React.DragEvent<HTMLTableRowElement>, track: TrackItem) => {
    e.dataTransfer.setData('application/x-underground-track', JSON.stringify(track));
    e.dataTransfer.effectAllowed = 'copy';
  };

  const platformButtons: {
    key: keyof TrackItem['links'];
    short: string;
    label: string;
    accentClass: string;
  }[] = [
    { key: 'youtube', short: 'YT', label: 'YouTube', accentClass: 'hover:border-red-400/60 hover:text-red-300' },
    { key: 'spotify', short: 'SP', label: 'Spotify', accentClass: 'hover:border-emerald-400/60 hover:text-emerald-300' },
    { key: 'soundcloud', short: 'SC', label: 'SoundCloud', accentClass: 'hover:border-orange-400/60 hover:text-orange-300' },
    { key: 'mixcloud', short: 'MC', label: 'Mixcloud', accentClass: 'hover:border-[#C084FC]/60 hover:text-[#C084FC]' },
    { key: 'beatport', short: 'BP', label: 'Beatport', accentClass: 'hover:border-[#CCFF00]/75 hover:text-[#CCFF00]' },
  ];

  return (
    <section id="tracklist" className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-[Oswald] text-2xl font-bold tracking-tight text-white">
            DESGLOSE DE TRACKLIST
          </h2>
          <p className="mt-0.5 text-xs text-neutral-400">
            Arrastra cualquier fila directamente a un plato o pulsa Deck A / B para probar la mezcla.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Live Search */}
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#C084FC]"
              aria-hidden="true"
            />
            <label htmlFor="tracklist-search" className="sr-only">
              Filtrar temas de la tracklist
            </label>
            <input
              id="tracklist-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar artista, tema o clave..."
              className="w-60 rounded-lg border border-white/12 bg-[#1B1B24] py-1.5 pr-3 pl-8 text-xs text-white placeholder-neutral-500 focus:border-[#CCFF00]/70 focus:outline-none"
            />
          </div>

          {/* Harmonic Match Filter */}
          {deckATrack && (
            <button
              type="button"
              aria-pressed={onlyHarmonic}
              onClick={() => setOnlyHarmonic((v) => !v)}
              className={`cursor-pointer whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                onlyHarmonic
                  ? 'border-[#CCFF00] bg-[#CCFF00]/15 text-[#CCFF00]'
                  : 'border-white/12 bg-[#1B1B24] text-neutral-300 hover:border-[#9D4EDD]/60 hover:text-white'
              }`}
            >
              Armónicos con {deckATrack.camelotKey}
            </button>
          )}

          {/* Copy Tracklist */}
          <button
            type="button"
            onClick={() => void handleCopyTracklist()}
            className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/12 bg-[#1B1B24] px-3 py-1.5 text-xs font-medium text-neutral-200 transition-colors hover:border-[#C084FC]/60 hover:text-white"
          >
            {copiedFeedback ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#CCFF00]" aria-hidden="true" />
                Copiado
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copiar lista
              </>
            )}
          </button>

          {/* Export CUE Sheet */}
          <button
            type="button"
            onClick={handleDownloadCue}
            className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/12 bg-[#1B1B24] px-3 py-1.5 text-xs font-medium text-neutral-200 transition-colors hover:border-[#CCFF00]/65 hover:text-[#CCFF00]"
          >
            {cueFeedback ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#CCFF00]" aria-hidden="true" />
                .CUE listo
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Exportar .CUE
              </>
            )}
          </button>

          {/* Save Tracked Session to Google Cloud */}
          {onSaveSessionToCloud && (
            <button
              type="button"
              disabled={isSavingCloud}
              data-testid="tracklist-save-cloud-btn"
              onClick={onSaveSessionToCloud}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#CCFF00] px-3.5 py-1.5 text-xs font-bold text-[#121218] shadow-[0_0_14px_rgba(204,255,0,0.25)] transition-colors hover:bg-[#DCFF4D] disabled:opacity-60"
            >
              {isSavingCloud ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {isSavingCloud
                ? 'Guardando…'
                : isCloudLoggedIn
                  ? 'Guardar en mi nube'
                  : 'Guardar con Google'}
            </button>
          )}
        </div>
      </div>

      {/* Table Surface */}
      <div className="overflow-hidden rounded-2xl border border-[#9D4EDD]/30 bg-[#1B1B24]">
        {isLoading ? (
          <div className="divide-y divide-white/8 p-4" aria-busy="true" aria-label="Cargando tracklist">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between gap-4 py-3.5">
                <div className="h-4 w-12 animate-pulse rounded bg-white/10" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-56 animate-pulse rounded bg-white/12" />
                  <div className="h-3 w-36 animate-pulse rounded bg-white/8" />
                </div>
                <div className="h-4 w-20 animate-pulse rounded bg-white/10" />
                <div className="h-7 w-40 animate-pulse rounded bg-white/10" />
              </div>
            ))}
          </div>
        ) : filteredTracks.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-neutral-300">
              No hay temas que coincidan con el filtro actual.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setOnlyHarmonic(false);
              }}
              className="mt-3 cursor-pointer text-xs font-semibold text-[#CCFF00] underline underline-offset-4"
            >
              Limpiar filtros
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#9D4EDD]/25 bg-[#15151E] text-[11px] font-semibold tracking-wider text-neutral-400">
                  <th className="w-10 py-3 pl-4"></th>
                  <th className="w-20 py-3">MINUTO</th>
                  <th className="py-3">TEMA / ARTISTA</th>
                  <th className="w-24 py-3 text-right">BPM</th>
                  <th className="w-28 py-3 text-center">ESCALA / CLAVE</th>
                  <th className="w-24 py-3">ENERGÍA</th>
                  <th className="w-56 py-3">PROBAR EN CABINA</th>
                  <th className="w-52 py-3 pr-4 text-right">ESCUCHAR EN</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8 text-sm">
                {filteredTracks.map((track, rowIdx) => {
                  const isOnA = deckATrack?.id === track.id;
                  const isOnB = deckBTrack?.id === track.id;
                  const isSaved = savedTrackIds.has(track.id);
                  const nextTrack =
                    session.tracks[
                      session.tracks.findIndex((t) => t.id === track.id) + 1
                    ] ?? filteredTracks[rowIdx + 1] ?? null;
                  const scale = camelotToMusicalScale(track.camelotKey, track.musicalKey);
                  const harmonicVsA =
                    deckATrack && deckATrack.id !== track.id
                      ? getHarmonicCompatibility(deckATrack.camelotKey, track.camelotKey)
                      : null;

                  return (
                    <tr
                      key={track.id}
                      draggable
                      onDragStart={(e) => handleDragStart(e, track)}
                      className={`group transition-colors hover:bg-white/[0.03] ${
                        isOnA
                          ? 'bg-[#CCFF00]/[0.07]'
                          : isOnB
                            ? 'bg-[#9D4EDD]/[0.11]'
                            : ''
                      }`}
                    >
                      {/* Drag Grip + Save */}
                      <td className="py-3 pl-3">
                        <div className="flex items-center gap-1.5">
                          <span
                            title="Arrastra este tema a un plato"
                            className="cursor-grab text-neutral-500 group-hover:text-neutral-200 active:cursor-grabbing"
                          >
                            <GripVertical className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <button
                            type="button"
                            aria-label={
                              isSaved
                                ? `Quitar ${track.title} de Mi Crate`
                                : `Guardar ${track.title} en Mi Crate`
                            }
                            onClick={() => onToggleSaveTrack(track)}
                            className={`cursor-pointer p-1 transition-colors ${
                              isSaved
                                ? 'text-[#CCFF00]'
                                : 'text-neutral-500 hover:text-neutral-200'
                            }`}
                          >
                            <Bookmark
                              className="h-3.5 w-3.5"
                              fill={isSaved ? 'currentColor' : 'none'}
                              aria-hidden="true"
                            />
                          </button>
                        </div>
                      </td>

                      {/* Timestamp */}
                      <td className="py-3 font-mono text-xs tabular-nums text-neutral-300">
                        <div>{track.timestamp}</div>
                        <div className="text-[10px] text-neutral-500">
                          #{String(track.position).padStart(2, '0')}
                        </div>
                      </td>

                      {/* Title, Artist, Label, Transition Note */}
                      <td className="py-3 pr-4">
                        <div className="flex items-baseline gap-2">
                          <span className="font-semibold text-white">{track.title}</span>
                          {track.year && (
                            <span className="font-mono text-[11px] tabular-nums text-neutral-400">
                              {track.year}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-neutral-400">
                          <span className="text-neutral-200">{track.artist}</span>
                          {track.label && (
                            <>
                              <span aria-hidden="true" className="text-[#9D4EDD]">·</span>
                              <span>{track.label}</span>
                            </>
                          )}
                          <span aria-hidden="true" className="text-[#9D4EDD]">·</span>
                          <span>{track.genre}</span>
                        </div>
                        {track.transitionNote && (
                          <p className="mt-1 text-[11px] text-neutral-400">
                            {track.transitionNote}
                          </p>
                        )}
                      </td>

                      {/* BPM */}
                      <td className="py-3 text-right font-mono text-xs font-semibold tabular-nums text-white">
                        {track.bpm}
                      </td>

                      {/* Camelot Key + Musical Scale + Harmonic Compatibility vs Deck A */}
                      <td className="py-3 text-center">
                        <div className="font-mono text-xs font-bold tabular-nums text-white">
                          {scale.shortKey}{' '}
                          <span className="text-[#C084FC]">({track.camelotKey})</span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-neutral-400">
                          {scale.spanishName}
                        </div>
                        {harmonicVsA?.compatible && (
                          <div className="mt-0.5 text-[10px] font-semibold text-[#CCFF00]">
                            Armónico
                          </div>
                        )}
                      </td>

                      {/* Energy Meter Bar */}
                      <td className="py-3">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-14 overflow-hidden rounded-full bg-white/10">
                            <div
                              style={{ width: `${track.energy * 10}%` }}
                              className="h-full bg-gradient-to-r from-[#9D4EDD] to-[#CCFF00]"
                            />
                          </div>
                          <span className="font-mono text-[11px] tabular-nums text-neutral-300">
                            {track.energy}/10
                          </span>
                        </div>
                      </td>

                      {/* Load onto Deck A / B + Practice Exact DJ Transition */}
                      <td className="py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={`Cargar ${track.title} en Deck A`}
                            onClick={() => onLoadTrack('A', track)}
                            className={`cursor-pointer whitespace-nowrap rounded-md border px-2 py-1 font-mono text-[11px] font-bold transition-colors ${
                              isOnA
                                ? 'border-[#CCFF00] bg-[#CCFF00] text-[#121218]'
                                : 'border-white/15 bg-[#232330] text-neutral-200 hover:border-[#CCFF00]/75 hover:text-[#CCFF00]'
                            }`}
                          >
                            Deck A
                          </button>
                          <button
                            type="button"
                            aria-label={`Cargar ${track.title} en Deck B`}
                            onClick={() => onLoadTrack('B', track)}
                            className={`cursor-pointer whitespace-nowrap rounded-md border px-2 py-1 font-mono text-[11px] font-bold transition-colors ${
                              isOnB
                                ? 'border-[#C084FC] bg-[#9D4EDD] text-white'
                                : 'border-white/15 bg-[#232330] text-neutral-200 hover:border-[#C084FC]/75 hover:text-[#C084FC]'
                            }`}
                          >
                            Deck B
                          </button>
                          {nextTrack && (
                            <button
                              type="button"
                              aria-label={`Practicar mezcla de ${track.title} a ${nextTrack.title}`}
                              title={`Carga #${track.position} en Deck A y #${nextTrack.position} en Deck B listo antes de la marca SOLTAR`}
                              onClick={() => onPracticeTransition(track, nextTrack)}
                              className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-[#9D4EDD]/55 bg-[#9D4EDD]/15 px-2 py-1 text-[11px] font-semibold text-[#E9D5FF] transition-colors hover:bg-[#9D4EDD]/30"
                            >
                              <GraduationCap className="h-3 w-3 text-[#CCFF00]" aria-hidden="true" />
                              <span>Practicar</span>
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Direct Platform Listening Links */}
                      <td className="py-3 pr-4">
                        <div className="flex items-center justify-end gap-1">
                          {platformButtons.map((platform) => (
                            <a
                              key={platform.key}
                              href={track.links[platform.key]}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Escuchar ${track.title} en ${platform.label}`}
                              title={`Abrir en ${platform.label}`}
                              className={`inline-flex h-7 items-center gap-0.5 rounded border border-white/10 bg-[#14141C] px-2 font-mono text-[10px] font-semibold text-neutral-300 transition-colors ${platform.accentClass}`}
                            >
                              <span>{platform.short}</span>
                              <ExternalLink className="h-2.5 w-2.5 opacity-60" aria-hidden="true" />
                            </a>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
