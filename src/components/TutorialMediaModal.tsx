import React, { useRef, useState } from 'react';
import {
  Download,
  FileText,
  Headphones,
  Loader2,
  PlayCircle,
  Radio,
  Volume2,
  X,
} from 'lucide-react';
import introPoster from '../assets/images/underground_sennheiser_intro_1796143530147.jpg';

interface TutorialMediaModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ChapterItem {
  label: string;
  timeSec: number;
  tag: string;
}

const CHAPTERS: ChapterItem[] = [
  { label: 'Intro Logo + Cascos Sennheiser', timeSec: 0, tag: '00:00' },
  { label: 'Trackear sesiones (Enlace o MP3 sin límite)', timeSec: 17, tag: '00:17' },
  { label: 'Desglose Tracklist + Guardar con Google', timeSec: 42, tag: '00:42' },
  { label: 'Cabina Underground: Technics vs Pioneer', timeSec: 69, tag: '01:09' },
  { label: 'Pinchar desde cero: PLAY, SYNC y CUE', timeSec: 93, tag: '01:33' },
  { label: 'Marca SOLTAR (Mezcla perfecta paso a paso)', timeSec: 117, tag: '01:57' },
  { label: 'Crossfader, EQ Low y Cabina Horizontal', timeSec: 140, tag: '02:20' },
  { label: 'Instalar App, Google y Guía PDF', timeSec: 164, tag: '02:44' },
];

const LIVE_RADIO_SCRIPT =
  '¡Muy buenas familia de la música electrónica! Bienvenidos a Underground DJ Community, tu cabina en el bolsillo para dar tus primeros pasos como deejay. Con esta app puedes pegar el enlace de cualquier sesión de YouTube, SoundCloud o Mixcloud, o subir tus propios sets en MP3 o WAV sin límite de megas, para sacar el tracklist real tema a tema. Después, con un solo toque, cargas esos mismos temas en el Deck A y el Deck B de la cabina, ves debajo el nombre, los BPM y la escala musical, pulsas SYNC para igualar el ritmo y sigues la marca luminosa SOLTAR para clavar tu primera mezcla perfecta. Inicia sesión con Google para guardar todos tus trackeos en la nube y gira el móvil en horizontal para pinchar como en el club.';

export const TutorialMediaModal: React.FC<TutorialMediaModalProps> = ({ isOpen, onClose }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [activeChapter, setActiveChapter] = useState(0);
  const [isLoadingRadio, setIsLoadingRadio] = useState(false);
  const [radioError, setRadioError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  if (!isOpen) return null;

  const jumpToChapter = (idx: number, sec: number) => {
    setActiveChapter(idx);
    const v = videoRef.current;
    if (v) {
      v.currentTime = Math.min(sec, Math.max(0, (v.duration || 72) - 1));
      void v.play().catch(() => {});
    }
  };

  const handlePlayLiveRadioVoice = async () => {
    setRadioError(null);
    setIsLoadingRadio(true);
    try {
      const res = await fetch('/api/tutorial-voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: LIVE_RADIO_SCRIPT,
          voiceName: 'Fenrir',
        }),
      });
      if (!res.ok) {
        throw new Error('La locución en directo no está disponible ahora mismo; usa el reproductor de vídeo.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      if (audioRef.current) {
        audioRef.current.pause();
      }
      const audio = new Audio(url);
      audioRef.current = audio;
      await audio.play();
    } catch (err) {
      setRadioError(
        err instanceof Error ? err.message : 'No se pudo reproducir la locución ahora mismo.'
      );
    } finally {
      setIsLoadingRadio(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 backdrop-blur-md sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Vídeo tutorial y guía PDF de Underground DJ Community"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#9D4EDD]/45 bg-[#121218] shadow-[0_24px_90px_rgba(0,0,0,0.85)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between border-b border-white/10 bg-[#1B1B24] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#CCFF00]/45 bg-[#CCFF00]/10 text-[#CCFF00]">
              <Headphones className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-[Oswald] text-xl font-bold tracking-wide text-white">
                VÍDEO TUTORIAL &amp; GUÍA PDF · <span className="text-[#CCFF00]">CABINA UNDERGROUND</span>
              </h2>
              <p className="text-xs text-neutral-400">
                Explicado desde cero en formato móvil con voz de locutor de radio musical
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar vídeo tutorial"
            className="cursor-pointer rounded-full border border-white/15 bg-white/5 p-2 text-neutral-300 transition-colors hover:border-[#CCFF00]/60 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content grid: Vertical Phone Video on left, Chapters & Downloads on right */}
        <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 md:grid-cols-12">
          {/* Mobile Phone Video Frame */}
          <div className="flex flex-col items-center justify-center md:col-span-6">
            <div className="relative w-full max-w-[310px] overflow-hidden rounded-[2rem] border-[4px] border-[#2A2A3B] bg-black shadow-[0_0_40px_rgba(157,78,221,0.35)]">
              <div className="mx-auto my-2 h-1.5 w-16 rounded-full bg-white/15" />
              <video
                ref={videoRef}
                controls
                playsInline
                preload="metadata"
                poster={introPoster}
                className="aspect-[9/16] w-full bg-[#121218] object-contain"
              >
                <source src="/downloads/underground-dj-tutorial.mp4" type="video/mp4" />
                Tu navegador no soporta vídeo MP4. Descárgalo abajo.
              </video>
            </div>
          </div>

          {/* Right column: Chapters + Download Buttons */}
          <div className="flex flex-col justify-between gap-4 md:col-span-6">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#C084FC]">
                <Radio className="h-4 w-4 text-[#CCFF00]" />
                Capítulos del tutorial (pantalla de móvil)
              </div>

              <div className="space-y-1.5">
                {CHAPTERS.map((chap, idx) => (
                  <button
                    key={chap.tag}
                    type="button"
                    onClick={() => jumpToChapter(idx, chap.timeSec)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors ${
                      activeChapter === idx
                        ? 'border-[#CCFF00]/70 bg-[#CCFF00]/12 text-white'
                        : 'border-white/10 bg-[#1B1B24] text-neutral-300 hover:border-[#9D4EDD]/60 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 font-semibold">
                      <PlayCircle
                        className={`h-4 w-4 shrink-0 ${
                          activeChapter === idx ? 'text-[#CCFF00]' : 'text-[#C084FC]'
                        }`}
                      />
                      {chap.label}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-[#CCFF00]">
                      {chap.tag}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Download & Radio Voiceover Actions */}
            <div className="space-y-2.5 rounded-xl border border-[#9D4EDD]/35 bg-[#1B1B24] p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-white">
                Descargas oficiales
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <a
                  href="/downloads/underground-dj-tutorial.mp4"
                  download="Underground-DJ-Tutorial.mp4"
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[#CCFF00] px-4 py-2.5 text-xs font-bold text-[#121218] shadow-[0_0_16px_rgba(204,255,0,0.28)] transition-colors hover:bg-[#DCFF4D]"
                >
                  <Download className="h-4 w-4" />
                  Descargar Vídeo MP4
                </a>
                <a
                  href="/downloads/underground-dj-guia.pdf"
                  download="Underground-DJ-Guia-Oficial.pdf"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-[#C084FC]/60 bg-[#9D4EDD] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#B065F0]"
                >
                  <FileText className="h-4 w-4 text-[#CCFF00]" />
                  Descargar Guía PDF
                </a>
              </div>

              <button
                type="button"
                disabled={isLoadingRadio}
                onClick={() => void handlePlayLiveRadioVoice()}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-white/15 bg-[#121218] px-4 py-2 text-xs font-semibold text-neutral-200 transition-colors hover:border-[#CCFF00]/60 hover:text-white disabled:opacity-60"
              >
                {isLoadingRadio ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#CCFF00]" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-[#CCFF00]" />
                )}
                {isLoadingRadio
                  ? 'Generando locución de radio…'
                  : 'Escuchar resumen locutado en radio'}
              </button>

              {radioError && (
                <p className="text-[11px] text-amber-300">{radioError}</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
