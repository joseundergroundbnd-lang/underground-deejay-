import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkCheck,
  ExternalLink,
  FileAudio,
  FileText,
  Link2,
  Loader2,
  Music2,
  PlayCircle,
  Upload,
} from 'lucide-react';
import type { MixSession } from '../types/dj';
import { detectSocialPlatform } from '../utils/djMath';
import { DEMO_SESSIONS } from '../data/demoSessions';

export interface AnalysisProgressState {
  percent: number;
  label: string;
  detail?: string;
}

interface MixAnalyzerBarProps {
  mode: 'url' | 'upload';
  onModeChange: (mode: 'url' | 'upload') => void;
  isAnalyzing: boolean;
  analysisProgress?: AnalysisProgressState | null;
  analyzeError: string | null;
  activeSession: MixSession;
  fingerprintProvider?: 'acrcloud' | 'audd' | null;
  onAnalyzeUrl: (url: string, extraContext?: string) => Promise<void>;
  onUploadSessionFile: (file: File, extraContext?: string) => Promise<void>;
  onCancelAnalysis?: () => void;
  onSelectDemoSession: (session: MixSession) => void;
  onClearError: () => void;
  onOpenTutorialModal?: () => void;
  onSaveSessionToCloud?: () => void;
  isSavingCloud?: boolean;
}

export const MixAnalyzerBar: React.FC<MixAnalyzerBarProps> = ({
  mode,
  onModeChange,
  isAnalyzing,
  analysisProgress,
  analyzeError,
  activeSession,
  fingerprintProvider = null,
  onAnalyzeUrl,
  onUploadSessionFile,
  onCancelAnalysis,
  onSelectDemoSession,
  onClearError,
  onOpenTutorialModal,
  onSaveSessionToCloud,
  isSavingCloud = false,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [contextInput, setContextInput] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [isDragHover, setIsDragHover] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const detected = urlInput.trim() ? detectSocialPlatform(urlInput) : null;

  const handleSubmitUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    onClearError();
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setLocalError('Pega un enlace de YouTube, SoundCloud, Mixcloud, Instagram o TikTok.');
      return;
    }
    const check = detectSocialPlatform(trimmed);
    if (!check.valid) {
      setLocalError('El enlace no parece válido. Incluye el dominio completo (ej. youtube.com/watch?v=...).');
      return;
    }
    setLocalError(null);
    await onAnalyzeUrl(check.normalizedUrl, contextInput.trim() || undefined);
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    onClearError();
    setLocalError(null);
    if (!file.type.startsWith('audio/') && !/\.(mp3|wav|m4a|ogg|flac|aac|aiff|webm)$/i.test(file.name)) {
      setLocalError('Formato no soportado. Sube un archivo MP3, WAV, M4A, OGG, AAC o FLAC.');
      return;
    }
    await onUploadSessionFile(file, contextInput.trim() || undefined);
  };

  const displayError = localError || analyzeError;

  return (
    <section
      id="analizador"
      className="vinyl-backdrop relative border-b border-[#9D4EDD]/25 bg-[#121218]"
    >
      <div className="mx-auto grid max-w-[1440px] grid-cols-1 items-center gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-7">
        {/* Left: Bold condensed display + unified Mix/Upload workbench */}
        <div className="min-w-0 lg:col-span-8">
          <h1
            className="font-[Oswald] text-3xl font-bold leading-[1.02] tracking-tight text-white sm:text-4xl lg:text-[2.8rem]"
            style={{ textWrap: 'balance' }}
          >
            TUS PRIMEROS PASOS EN CABINA:{' '}
            <span className="text-[#CCFF00]">DESGLOSA</span> Y{' '}
            <span className="text-[#C084FC]">MEZCLA</span> CUALQUIER SESIÓN
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-neutral-300">
            Pega un enlace de YouTube, SoundCloud, Mixcloud, Instagram o TikTok —o sube tu propia
            sesión en audio sin límite de megas— para sacar cada tema y practicar la mezcla paso a paso.
          </p>

          {/* Direct Tutorial Video + PDF Guide + Google Save Action Strip */}
          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            {onOpenTutorialModal && (
              <button
                type="button"
                data-testid="hero-video-tutorial-btn"
                onClick={onOpenTutorialModal}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#CCFF00]/65 bg-[#CCFF00]/12 px-3.5 py-1.5 text-xs font-bold text-[#CCFF00] transition-colors hover:bg-[#CCFF00]/22"
              >
                <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Ver Vídeo Tutorial (Radio)
              </button>
            )}
            <a
              href="/downloads/underground-dj-guia.pdf"
              download="Underground-DJ-Guia-Oficial.pdf"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="hero-pdf-guide-btn"
              className="inline-flex items-center gap-2 rounded-full border border-[#9D4EDD]/65 bg-[#9D4EDD]/15 px-3.5 py-1.5 text-xs font-bold text-[#E9D5FF] transition-colors hover:bg-[#9D4EDD]/30 hover:text-white"
            >
              <FileText className="h-3.5 w-3.5 text-[#CCFF00]" aria-hidden="true" />
              Descargar Guía PDF
            </a>
            {onSaveSessionToCloud && (
              <button
                type="button"
                disabled={isSavingCloud}
                data-testid="hero-save-google-btn"
                onClick={onSaveSessionToCloud}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/15 bg-[#1B1B24] px-3.5 py-1.5 text-xs font-semibold text-neutral-200 transition-colors hover:border-[#CCFF00]/60 hover:text-[#CCFF00] disabled:opacity-60"
              >
                {isSavingCloud ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#CCFF00]" aria-hidden="true" />
                ) : (
                  <BookmarkCheck className="h-3.5 w-3.5 text-[#C084FC]" aria-hidden="true" />
                )}
                Guardar Trackeo (Google)
              </button>
            )}
          </div>

          {/* Interactive Mode Switcher */}
          <div
            role="tablist"
            aria-label="Modo de entrada de sesión"
            className="mt-4 inline-flex max-w-full flex-wrap rounded-full border border-[#9D4EDD]/30 bg-[#1B1B24] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'url'}
              onClick={() => {
                onModeChange('url');
                setLocalError(null);
                onClearError();
              }}
              className={`inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold transition-colors duration-150 ${
                mode === 'url'
                  ? 'bg-[#9D4EDD] text-white shadow-[0_0_14px_rgba(157,78,221,0.45)]'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Link2 className="h-3.5 w-3.5 text-[#CCFF00]" aria-hidden="true" />
              Enlace de sesión
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'upload'}
              onClick={() => {
                onModeChange('upload');
                setLocalError(null);
                onClearError();
              }}
              className={`inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold transition-colors duration-150 ${
                mode === 'upload'
                  ? 'bg-[#9D4EDD] text-white shadow-[0_0_14px_rgba(157,78,221,0.45)]'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Upload className="h-3.5 w-3.5 text-[#CCFF00]" aria-hidden="true" />
              Subir audio directo
            </button>
          </div>

          {/* Mode Panel */}
          {mode === 'url' ? (
            <form onSubmit={handleSubmitUrl} noValidate className="mt-4 space-y-3">
              <div className="flex flex-col gap-2 rounded-2xl border border-[#9D4EDD]/35 bg-[#1B1B24] p-2 shadow-[0_8px_28px_rgba(0,0,0,0.35)] sm:flex-row sm:items-center sm:rounded-full">
                <div className="flex flex-1 items-center gap-3 px-3">
                  <Link2 className="h-4 w-4 shrink-0 text-[#C084FC]" aria-hidden="true" />
                  <label htmlFor="mix-url-input" className="sr-only">
                    Enlace de la sesión DJ o red social
                  </label>
                  <input
                    id="mix-url-input"
                    type="url"
                    value={urlInput}
                    onChange={(e) => {
                      setUrlInput(e.target.value);
                      if (localError) setLocalError(null);
                    }}
                    placeholder="Pega enlace de YouTube, SoundCloud, Mixcloud, Instagram o TikTok..."
                    className="w-full bg-transparent py-2 text-sm text-white placeholder-neutral-500 focus:outline-none"
                    disabled={isAnalyzing}
                  />
                  {detected && detected.valid && (
                    <span className="shrink-0 font-mono text-xs font-semibold text-[#CCFF00]">
                      {detected.label}
                    </span>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={isAnalyzing}
                  className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#CCFF00] px-6 py-2.5 text-sm font-bold text-[#121218] shadow-[0_0_18px_rgba(204,255,0,0.28)] transition-colors duration-150 hover:bg-[#DCFF4D] disabled:cursor-not-allowed disabled:opacity-60 sm:rounded-full"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Analizando...
                    </>
                  ) : (
                    'Recuperar tracklist'
                  )}
                </button>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-400">
                  <span>YouTube</span>
                  <span aria-hidden="true" className="text-[#9D4EDD]">·</span>
                  <span>SoundCloud</span>
                  <span aria-hidden="true" className="text-[#9D4EDD]">·</span>
                  <span>Mixcloud</span>
                  <span aria-hidden="true" className="text-[#9D4EDD]">·</span>
                  <span>Instagram Reels</span>
                  <span aria-hidden="true" className="text-[#9D4EDD]">·</span>
                  <span>TikTok</span>
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="mix-context-input" className="sr-only">
                    Nombre del DJ o pista opcional
                  </label>
                  <input
                    id="mix-context-input"
                    type="text"
                    value={contextInput}
                    onChange={(e) => setContextInput(e.target.value)}
                    placeholder="Opcional: DJ o club (mejora la búsqueda)"
                    className="w-full rounded-lg border border-white/12 bg-[#1B1B24] px-3 py-1.5 text-xs text-neutral-100 placeholder-neutral-500 focus:border-[#CCFF00]/70 focus:outline-none sm:w-72"
                    disabled={isAnalyzing}
                  />
                </div>
              </div>
            </form>
          ) : (
            <div className="mt-4 space-y-2.5">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragHover(true);
                }}
                onDragLeave={() => setIsDragHover(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragHover(false);
                  const file = e.dataTransfer.files?.[0];
                  void handleFileSelected(file);
                }}
                className={`flex flex-col items-center justify-between gap-4 rounded-2xl border border-dashed px-6 py-5 transition-colors sm:flex-row ${
                  isDragHover
                    ? 'border-[#CCFF00] bg-[#CCFF00]/10'
                    : 'border-[#9D4EDD]/45 bg-[#1B1B24]'
                }`}
              >
                <div className="flex items-center gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#9D4EDD]/35 bg-[#232330] text-[#CCFF00]">
                    <FileAudio className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-white">
                      Arrastra tu sesión DJ aquí o selecciona un archivo
                    </p>
                    <p className="mt-0.5 text-xs text-neutral-300">
                      <span className="font-semibold text-[#CCFF00]">Sin límite de megas</span> ·
                      MP3, WAV, M4A, OGG, AAC o FLAC · Troceado seguro (&lt; 480 KB/tramo) cada ~2 min.
                    </p>
                  </div>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac,.aiff,.webm"
                  aria-label="Seleccionar archivo de audio de sesión DJ"
                  className="hidden"
                  onChange={(e) => {
                    const selected = e.target.files?.[0];
                    e.target.value = '';
                    void handleFileSelected(selected);
                  }}
                />
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-full bg-[#CCFF00] px-5 py-2.5 text-xs font-bold text-[#121218] shadow-[0_0_16px_rgba(204,255,0,0.28)] transition-colors hover:bg-[#DCFF4D] disabled:opacity-60"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Analizando...
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4" aria-hidden="true" />
                      Elegir archivo
                    </>
                  )}
                </button>
              </div>

              {/* Honest Shazam-grade Acoustic Fingerprinting Status Strip */}
              <div
                data-testid="fingerprint-status-strip"
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-[11px] ${
                  fingerprintProvider
                    ? 'border-[#CCFF00]/45 bg-[#CCFF00]/10 text-[#DCFF4D]'
                    : 'border-[#9D4EDD]/35 bg-[#1B1B24] text-neutral-300'
                }`}
              >
                {fingerprintProvider ? (
                  <span>
                    <strong className="text-[#CCFF00]">
                      Reconocimiento acústico tipo Shazam activo (
                      {fingerprintProvider === 'acrcloud' ? 'ACRCloud' : 'AudD'})
                    </strong>{' '}
                    · Identificación exacta de temas instrumentales y enlaces directos Spotify/YouTube.
                  </span>
                ) : (
                  <span>
                    <strong className="text-[#C084FC]">Reconocimiento exacto tipo Shazam (opcional):</strong>{' '}
                    Para clavar temas instrumentales de tus sesiones MP3 sin fallos, activa gratis{' '}
                    <a
                      href="https://console.acrcloud.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-[#CCFF00] underline decoration-[#CCFF00]/50 underline-offset-2 hover:text-[#DCFF4D]"
                    >
                      ACRCloud
                    </a>{' '}
                    o{' '}
                    <a
                      href="https://dashboard.audd.io/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-[#CCFF00] underline decoration-[#CCFF00]/50 underline-offset-2 hover:text-[#DCFF4D]"
                    >
                      AudD
                    </a>{' '}
                    en Vercel (Environment Variables). Sin huella acústica solo se identifican letras y temas muy conocidos sin inventar títulos.
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-xs text-neutral-400">
                  Sesiones de 130 MB, 500 MB o 2 horas: se cortan localmente sin saturar memoria ni red.
                </span>
                <div className="flex items-center gap-2">
                  <label htmlFor="upload-context-input" className="sr-only">
                    DJ, estilo o pista opcional para mayor precisión
                  </label>
                  <input
                    id="upload-context-input"
                    type="text"
                    value={contextInput}
                    onChange={(e) => setContextInput(e.target.value)}
                    placeholder="Opcional: DJ, estilo o fiesta (más precisión)"
                    className="w-full rounded-lg border border-white/12 bg-[#1B1B24] px-3 py-1.5 text-xs text-neutral-100 placeholder-neutral-500 focus:border-[#CCFF00]/70 focus:outline-none sm:w-72"
                    disabled={isAnalyzing}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Live Chunked Analysis & Web Verification Progress Bar */}
          {isAnalyzing && analysisProgress && (
            <div
              role="status"
              aria-live="polite"
              data-testid="analysis-progress-panel"
              className="mt-3 rounded-xl border border-[#9D4EDD]/45 bg-[#1B1B24] px-4 py-3"
            >
              <div className="flex items-center justify-between gap-3 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#CCFF00]" aria-hidden="true" />
                  <span className="truncate font-semibold text-white">{analysisProgress.label}</span>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="font-mono text-xs font-bold tabular-nums text-[#CCFF00]">
                    {Math.round(analysisProgress.percent)}%
                  </span>
                  {onCancelAnalysis && (
                    <button
                      type="button"
                      onClick={onCancelAnalysis}
                      className="cursor-pointer rounded border border-white/15 px-2 py-0.5 text-[11px] text-neutral-300 transition-colors hover:border-red-400/50 hover:text-red-300"
                    >
                      Cancelar
                    </button>
                  )}
                </div>
              </div>
              {analysisProgress.detail && (
                <p className="mt-1 truncate text-[11px] text-neutral-400">
                  {analysisProgress.detail}
                </p>
              )}
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#9D4EDD] to-[#CCFF00] transition-all duration-300"
                  style={{ width: `${Math.max(4, Math.min(100, analysisProgress.percent))}%` }}
                />
              </div>
            </div>
          )}

          {/* Validation / API Error Banner */}
          {displayError && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-3 text-xs text-red-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <span>{displayError}</span>
            </div>
          )}

          {/* Curated quick-load underground sessions */}
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span className="text-xs text-neutral-400">Sesiones de prueba rápidas:</span>
            {DEMO_SESSIONS.map((demo) => {
              const isSelected = activeSession.id === demo.id;
              return (
                <button
                  key={demo.id}
                  type="button"
                  onClick={() => {
                    setLocalError(null);
                    onClearError();
                    onSelectDemoSession(demo);
                  }}
                  className={`cursor-pointer whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors duration-150 ${
                    isSelected
                      ? 'border-[#CCFF00]/80 bg-[#CCFF00]/14 text-[#CCFF00]'
                      : 'border-white/12 bg-[#1B1B24] text-neutral-300 hover:border-[#9D4EDD]/60 hover:text-white'
                  }`}
                >
                  {demo.dominantGenre} ({demo.tracks.length})
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Prominent Neon-Lit Underground Community Seal + Active Session Summary */}
        <div className="min-w-0 lg:col-span-4">
          <div className="rounded-2xl border border-[#9D4EDD]/35 bg-gradient-to-br from-[#1D1C29] via-[#1B1B24] to-[#15151E] p-5 shadow-[0_14px_36px_rgba(0,0,0,0.45)]">
            <div className="flex items-center gap-4">
              <div className="neon-underground-hero-ring relative flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[#CCFF00] bg-[#12111C] p-1">
                <img
                  src="/assets/aistudio/logounder_f44572f9.jpeg"
                  alt="Logo Underground DJ Community con halo neón violeta y lima"
                  referrerPolicy="no-referrer"
                  className="neon-underground-mark h-full w-full rounded-full object-cover mix-blend-screen"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold tracking-wide text-[#CCFF00]">
                  Sesión activa en cabina
                </p>
                <h2 className="mt-1 truncate text-base font-bold text-white">
                  {activeSession.title}
                </h2>
                <p className="mt-0.5 truncate text-xs font-medium text-[#C084FC]">
                  {activeSession.djName}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs tabular-nums text-neutral-200">
                  <span>{activeSession.tracks.length} temas</span>
                  <span aria-hidden="true" className="text-[#9D4EDD]">·</span>
                  <span>{activeSession.avgBpm} BPM</span>
                  <span aria-hidden="true" className="text-[#9D4EDD]">·</span>
                  <span>{activeSession.durationLabel}</span>
                </div>
              </div>
            </div>

            {activeSession.summary && (
              <p className="mt-4 border-t border-white/10 pt-3 text-xs leading-relaxed text-neutral-300">
                {activeSession.summary}
              </p>
            )}

            {activeSession.sources && activeSession.sources.length > 0 && (
              <div className="mt-3 border-t border-white/10 pt-3">
                <p className="text-[11px] font-medium text-neutral-400">
                  Fuentes encontradas en la web
                </p>
                <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                  {activeSession.sources.slice(0, 3).map((src) => (
                    <a
                      key={src.uri}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-[180px] items-center gap-1 truncate text-[11px] text-neutral-200 underline decoration-[#9D4EDD]/60 underline-offset-2 hover:text-[#CCFF00]"
                    >
                      <ExternalLink className="h-3 w-3 shrink-0 text-[#C084FC]" aria-hidden="true" />
                      <span className="truncate">{src.title}</span>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {activeSession.uploadedFileName && (
              <div className="mt-3 flex items-center gap-2 border-t border-white/10 pt-3 text-xs text-[#CCFF00]">
                <Music2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">Audio cargado: {activeSession.uploadedFileName}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
