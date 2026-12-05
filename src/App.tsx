import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Disc3, Maximize2, SlidersHorizontal } from 'lucide-react';
import type {
  BoothHardwareMode,
  ChannelMixerState,
  CrateEntry,
  DeckId,
  DeckState,
  MixerState,
  MixSession,
  TrackItem,
} from './types/dj';
import { DEMO_SESSIONS } from './data/demoSessions';
import { djAudioEngine } from './audio/djAudioEngine';
import {
  buildPlatformLinks,
  calculateEffectiveBpm,
  calculateSyncedPitch,
  formatTimestamp,
} from './utils/djMath';
import { Header } from './components/Header';
import { MixAnalyzerBar, type AnalysisProgressState } from './components/MixAnalyzerBar';
import { MixCoachBar } from './components/MixCoachBar';
import { DjayConsole } from './components/DjayConsole';
import { HorizontalBoothModal } from './components/HorizontalBoothModal';
import { OfflineIndicator } from './components/PWAInstallButton';
import { SessionEnergyChart } from './components/SessionEnergyChart';
import { TracklistTable } from './components/TracklistTable';
import { CrateSection } from './components/CrateSection';
import { TutorialMediaModal } from './components/TutorialMediaModal';
import { SavedSessionsModal } from './components/SavedSessionsModal';
import { useAuth } from './contexts/AuthContext';
import { computeMixCueMarkers, scoreDropTiming } from './utils/mixCoach';
import {
  blobToBase64,
  extractAudioChunksFromFile,
  mergeAnalyzedTrackChunks,
  type ChunkTrackCandidate,
} from './utils/audioChunker';

async function parseApiJson<T>(res: Response): Promise<T> {
  const rawText = await res.text();
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {} as T;
  }
  if (trimmed.startsWith('<')) {
    throw new Error(
      'El servidor devolvió una página HTML en lugar de datos JSON. Si estás en Vercel, vuelve a desplegar tras subir los últimos cambios de /api y vercel.json.'
    );
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error('Respuesta inesperada del servidor al procesar la solicitud.');
  }
}

function buildLocalSessionFromCandidates(
  fileName: string,
  durationSec: number,
  candidates: ChunkTrackCandidate[]
): MixSession {
  const tracks: TrackItem[] = candidates.map((c, idx) => {
    const baseLinks = buildPlatformLinks(c.artist, c.title);
    return {
      id: `trk-local-${Date.now()}-${idx + 1}`,
      position: idx + 1,
      timestamp: c.timestamp || formatTimestamp(c.timestampSec),
      timestampSec: c.timestampSec,
      artist: c.artist,
      title: c.remix ? `${c.title} (${c.remix})` : c.title,
      label: c.label,
      year: c.year,
      bpm: Math.round(c.bpm || 128),
      camelotKey: c.camelotKey || '8A',
      musicalKey: c.musicalKey,
      genre: c.genre || 'Electronic',
      energy: Math.min(10, Math.max(1, Math.round(c.energy || 7))),
      confidence: Math.min(100, Math.max(30, Math.round(c.confidence || 60))),
      transitionNote: c.transitionNote,
      links: {
        ...baseLinks,
        spotify: c.directSpotifyUrl || baseLinks.spotify,
        youtube: c.directYoutubeUrl || baseLinks.youtube,
      },
    };
  });

  const avgBpm =
    tracks.length > 0
      ? Math.round(tracks.reduce((sum, t) => sum + t.bpm, 0) / tracks.length)
      : 128;

  return {
    id: `mix-upload-${Date.now()}`,
    title: fileName.replace(/\.[^/.]+$/, ''),
    djName: 'Sesión subida',
    platform: 'upload',
    uploadedFileName: fileName,
    durationSec,
    durationLabel: formatTimestamp(durationSec),
    avgBpm,
    dominantGenre: tracks[0]?.genre || 'Club / DJ Set',
    analyzedAt: new Date().toISOString(),
    summary: `Tracklist generada a partir de ${tracks.length} tramos detectados en el archivo de audio.`,
    tracks,
  };
}

const CRATE_STORAGE_KEY = 'underground_crate_saved_tracks_v1';
const HISTORY_STORAGE_KEY = 'underground_crate_history_v1';
const HARDWARE_MODE_STORAGE_KEY = 'underground_crate_hardware_mode_v1';

function createInitialDeck(id: DeckId, track: TrackItem | null): DeckState {
  return {
    id,
    track,
    isPlaying: false,
    currentTime: 0,
    duration: 240,
    pitchPercent: 0,
    pitchRange: 16,
    rpm: 33,
    syncEnabled: false,
    isMaster: id === 'A',
    cuePoint: 0,
    hotCues: [null, null, null, null],
    loopBeats: 0,
    hasRealAudio: false,
  };
}

const INITIAL_CHANNEL: ChannelMixerState = {
  volume: 0.85,
  trim: 0,
  eqHigh: 0,
  eqMid: 0,
  eqLow: 0,
  filter: 0,
  cueActive: false,
};

const INITIAL_MIXER: MixerState = {
  crossfader: 0,
  crossfaderCurve: 'blend',
  masterVolume: 0.82,
  chA: { ...INITIAL_CHANNEL },
  chB: { ...INITIAL_CHANNEL },
  fxType: 'echo',
  fxTarget: 'MASTER',
  fxEnabled: false,
  fxDepth: 0.45,
  fxBeats: 1,
};

function loadSavedCrate(): CrateEntry[] {
  try {
    const raw = window.localStorage.getItem(CRATE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadSavedHistory(): MixSession[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return DEMO_SESSIONS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
    return DEMO_SESSIONS;
  } catch {
    return DEMO_SESSIONS;
  }
}

export default function App() {
  const [inputMode, setInputMode] = useState<'url' | 'upload'>('url');
  const [hardwareMode, setHardwareMode] = useState<BoothHardwareMode>(() => {
    try {
      const saved = window.localStorage.getItem(HARDWARE_MODE_STORAGE_KEY);
      return saved === 'pioneer' ? 'pioneer' : 'technics';
    } catch {
      return 'technics';
    }
  });
  const [activeSection, setActiveSection] = useState<string>('analizador');
  const [history, setHistory] = useState<MixSession[]>(() => loadSavedHistory());
  const [activeSession, setActiveSession] = useState<MixSession>(() => loadSavedHistory()[0] || DEMO_SESSIONS[0]);
  const [crate, setCrate] = useState<CrateEntry[]>(() => loadSavedCrate());

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState<AnalysisProgressState | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [boothNotice, setBoothNotice] = useState<string | null>(null);
  const [coachEnabled, setCoachEnabled] = useState(true);
  const [isHorizontalBoothOpen, setIsHorizontalBoothOpen] = useState(false);
  const [fingerprintProvider, setFingerprintProvider] = useState<'acrcloud' | 'audd' | null>(null);
  const [lastDropFeedback, setLastDropFeedback] = useState<{
    accuracy: number;
    label: string;
  } | null>(null);

  const [deckA, setDeckA] = useState<DeckState>(() =>
    createInitialDeck('A', (loadSavedHistory()[0] || DEMO_SESSIONS[0]).tracks[0] ?? null)
  );
  const [deckB, setDeckB] = useState<DeckState>(() =>
    createInitialDeck('B', (loadSavedHistory()[0] || DEMO_SESSIONS[0]).tracks[1] ?? null)
  );
  const [mixer, setMixer] = useState<MixerState>(INITIAL_MIXER);
  const [vuLevels, setVuLevels] = useState({ A: 0, B: 0, master: 0 });

  // Uploaded session AudioBuffer cache keyed by session.id so clicking any track seeks straight to its timestamp
  const sessionBuffersRef = useRef<Map<string, AudioBuffer>>(new Map());
  const noticeTimerRef = useRef<number | null>(null);
  const analysisAbortRef = useRef<AbortController | null>(null);

  const showNotice = useCallback((msg: string) => {
    setBoothNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setBoothNotice(null), 3200);
  }, []);

  // Load initial demo tracks into audio engine and check backend fingerprint provider on mount
  useEffect(() => {
    if (deckA.track) {
      void djAudioEngine.loadTrack('A', deckA.track, null, 0);
    }
    if (deckB.track) {
      void djAudioEngine.loadTrack('B', deckB.track, null, 0);
    }
    djAudioEngine.applyMixerState(INITIAL_MIXER);

    fetch('/api/health')
      .then((res) => (res.ok ? parseApiJson<{ fingerprintProvider?: 'acrcloud' | 'audd' | null }>(res) : null))
      .then((data) => {
        if (data?.fingerprintProvider === 'acrcloud' || data?.fingerprintProvider === 'audd') {
          setFingerprintProvider(data.fingerprintProvider);
        }
      })
      .catch(() => {
        // Ignore offline/health check errors
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist Crate & History
  useEffect(() => {
    try {
      window.localStorage.setItem(CRATE_STORAGE_KEY, JSON.stringify(crate));
    } catch {
      // ignore quota errors
    }
  }, [crate]);

  useEffect(() => {
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 12)));
    } catch {
      // ignore quota errors
    }
  }, [history]);

  useEffect(() => {
    try {
      window.localStorage.setItem(HARDWARE_MODE_STORAGE_KEY, hardwareMode);
    } catch {
      // ignore quota errors
    }
  }, [hardwareMode]);

  // Sync Mixer state to Web Audio API
  useEffect(() => {
    djAudioEngine.applyMixerState(mixer);
  }, [mixer]);

  // Smooth 60fps requestAnimationFrame playback clock & VU meter sync (only active while playing)
  useEffect(() => {
    if (!deckA.isPlaying && !deckB.isPlaying) {
      setVuLevels({ A: 0, B: 0, master: 0 });
      return;
    }

    let rafId = 0;
    let lastVuUpdate = 0;

    const tick = (now: number) => {
      if (deckA.isPlaying) {
        const tA = djAudioEngine.getDeckTime('A');
        setDeckA((prev) =>
          Math.abs(prev.currentTime - tA) >= 0.004 ? { ...prev, currentTime: tA } : prev
        );
      }
      if (deckB.isPlaying) {
        const tB = djAudioEngine.getDeckTime('B');
        setDeckB((prev) =>
          Math.abs(prev.currentTime - tB) >= 0.004 ? { ...prev, currentTime: tB } : prev
        );
      }
      if (now - lastVuUpdate >= 40) {
        lastVuUpdate = now;
        setVuLevels(djAudioEngine.getMeterLevels());
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [deckA.isPlaying, deckB.isPlaying]);

  const savedTrackIds = useMemo(
    () => new Set(crate.map((entry) => entry.track.id)),
    [crate]
  );

  const handleLoadTrackToDeck = useCallback(
    async (deckId: DeckId, track: TrackItem, customBuffer?: AudioBuffer | null) => {
      const sessionBuf = customBuffer ?? sessionBuffersRef.current.get(activeSession.id) ?? null;
      const startOffset = sessionBuf ? track.timestampSec : 0;

      const loaded = await djAudioEngine.loadTrack(deckId, track, sessionBuf, startOffset);

      const updateDeck = (prev: DeckState): DeckState => ({
        ...prev,
        track,
        currentTime: startOffset,
        duration: loaded.duration,
        pitchPercent: 0,
        syncEnabled: false,
        loopBeats: 0,
        hotCues: [null, null, null, null],
        hasRealAudio: loaded.hasRealAudio,
      });

      if (deckId === 'A') {
        setDeckA(updateDeck);
      } else {
        setDeckB(updateDeck);
      }
      djAudioEngine.setPitch(deckId, 0);
      showNotice(`Cargado "${track.title}" en Plato ${deckId}`);
    },
    [activeSession.id, showNotice]
  );

  const handleLoadLocalAudioOnDeck = useCallback(
    async (deckId: DeckId, file: File) => {
      try {
        const buffer = await djAudioEngine.decodeAudioFile(file);
        const cleanTitle = file.name.replace(/\.[^/.]+$/, '');
        const localTrack: TrackItem = {
          id: `local-${Date.now()}`,
          position: 1,
          timestamp: '00:00',
          timestampSec: 0,
          artist: 'Audio Local',
          title: cleanTitle,
          bpm: 128,
          camelotKey: '8A',
          genre: 'Local File',
          energy: 8,
          links: buildPlatformLinks('', cleanTitle),
        };
        await handleLoadTrackToDeck(deckId, localTrack, buffer);
        showNotice(`Audio local "${file.name}" listo en Plato ${deckId}`);
      } catch {
        setAnalyzeError(`No se pudo decodificar el archivo "${file.name}" en el navegador.`);
      }
    },
    [handleLoadTrackToDeck, showNotice]
  );

  const handleTogglePlay = useCallback(
    (deckId: DeckId) => {
      const targetDeck = deckId === 'A' ? deckA : deckB;
      const otherDeck = deckId === 'A' ? deckB : deckA;
      if (!targetDeck.track) return;

      djAudioEngine.warmUp();
      const nextPlaying = !targetDeck.isPlaying;
      djAudioEngine.setPlaying(deckId, nextPlaying);

      // Grade beginner timing using LIVE Web Audio clock (not stale React state)
      if (nextPlaying && otherDeck.isPlaying && otherDeck.track) {
        const liveOtherTime = djAudioEngine.getDeckTime(otherDeck.id);
        const otherBpm = calculateEffectiveBpm(otherDeck.track.bpm, otherDeck.pitchPercent);
        const markers = computeMixCueMarkers(otherDeck.track, otherDeck.duration, otherBpm);
        const result = scoreDropTiming(liveOtherTime, markers.mixOutSec, markers.beatSec);
        setLastDropFeedback(result);
        showNotice(result.label);
      }

      if (deckId === 'A') {
        setDeckA((prev) => ({ ...prev, isPlaying: nextPlaying }));
      } else {
        setDeckB((prev) => ({ ...prev, isPlaying: nextPlaying }));
      }
    },
    [deckA, deckB, showNotice]
  );

  const handleTempBend = useCallback((deckId: DeckId, bendPercent: number) => {
    djAudioEngine.setTempBend(deckId, bendPercent);
  }, []);

  const handlePitchChange = useCallback((deckId: DeckId, pitchPercent: number) => {
    const rounded = Math.round(pitchPercent * 10) / 10;
    djAudioEngine.setPitch(deckId, rounded);
    if (deckId === 'A') {
      setDeckA((prev) => ({ ...prev, pitchPercent: rounded, syncEnabled: false }));
    } else {
      setDeckB((prev) => ({ ...prev, pitchPercent: rounded, syncEnabled: false }));
    }
  }, []);

  const handleResetPitch = useCallback((deckId: DeckId) => {
    djAudioEngine.setPitch(deckId, 0);
    if (deckId === 'A') {
      setDeckA((prev) => ({ ...prev, pitchPercent: 0, syncEnabled: false }));
    } else {
      setDeckB((prev) => ({ ...prev, pitchPercent: 0, syncEnabled: false }));
    }
  }, []);

  const handleTogglePitchRange = useCallback((deckId: DeckId) => {
    const updater = (prev: DeckState): DeckState => ({
      ...prev,
      pitchRange: prev.pitchRange === 8 ? 16 : 8,
      pitchPercent: Math.max(
        -(prev.pitchRange === 8 ? 16 : 8),
        Math.min(prev.pitchRange === 8 ? 16 : 8, prev.pitchPercent)
      ),
    });
    if (deckId === 'A') setDeckA(updater);
    else setDeckB(updater);
  }, []);

  const handleSeek = useCallback((deckId: DeckId, targetSec: number) => {
    djAudioEngine.seek(deckId, targetSec);
    if (deckId === 'A') setDeckA((prev) => ({ ...prev, currentTime: targetSec }));
    else setDeckB((prev) => ({ ...prev, currentTime: targetSec }));
  }, []);

  const handlePitchBend = useCallback((deckId: DeckId, deltaSec: number) => {
    djAudioEngine.nudge(deckId, deltaSec);
    const updated = djAudioEngine.getDeckTime(deckId);
    if (deckId === 'A') setDeckA((prev) => ({ ...prev, currentTime: updated }));
    else setDeckB((prev) => ({ ...prev, currentTime: updated }));
  }, []);

  const handleHotCue = useCallback((deckId: DeckId, slot: number) => {
    const targetDeck = deckId === 'A' ? deckA : deckB;
    if (!targetDeck.track) return;
    const existing = targetDeck.hotCues[slot];

    if (existing !== null) {
      djAudioEngine.seek(deckId, existing);
      const setter = deckId === 'A' ? setDeckA : setDeckB;
      setter((prev) => ({ ...prev, currentTime: existing }));
    } else {
      const nowSec = djAudioEngine.getDeckTime(deckId);
      const setter = deckId === 'A' ? setDeckA : setDeckB;
      setter((prev) => {
        const nextCues = [...prev.hotCues];
        nextCues[slot] = nowSec;
        return { ...prev, hotCues: nextCues };
      });
      showNotice(`Hot Cue ${slot + 1} guardado en ${formatTimestamp(nowSec)} (Plato ${deckId})`);
    }
  }, [deckA, deckB, showNotice]);

  const handleClearHotCue = useCallback((deckId: DeckId, slot: number) => {
    const setter = deckId === 'A' ? setDeckA : setDeckB;
    setter((prev) => {
      const nextCues = [...prev.hotCues];
      nextCues[slot] = null;
      return { ...prev, hotCues: nextCues };
    });
  }, []);

  const handleToggleLoop = useCallback((deckId: DeckId, beats: 4 | 8 | 16) => {
    const setter = deckId === 'A' ? setDeckA : setDeckB;
    setter((prev) => {
      const nextLoop: 0 | 4 | 8 | 16 = prev.loopBeats === beats ? 0 : beats;
      djAudioEngine.setLoop(deckId, nextLoop);
      return { ...prev, loopBeats: nextLoop };
    });
  }, []);

  const handleSetMasterDeck = useCallback((deckId: DeckId) => {
    setDeckA((prev) => ({ ...prev, isMaster: deckId === 'A' }));
    setDeckB((prev) => ({ ...prev, isMaster: deckId === 'B' }));
  }, []);

  const handleSyncDeck = useCallback(
    (slaveId: DeckId) => {
      const masterId: DeckId = slaveId === 'A' ? 'B' : 'A';
      const slave = slaveId === 'A' ? deckA : deckB;
      const master = masterId === 'A' ? deckA : deckB;

      if (!slave.track || !master.track) return;

      if (slave.syncEnabled) {
        if (slaveId === 'A') setDeckA((p) => ({ ...p, syncEnabled: false }));
        else setDeckB((p) => ({ ...p, syncEnabled: false }));
        return;
      }

      const masterEffectiveBpm = calculateEffectiveBpm(master.track.bpm, master.pitchPercent);
      const synced = calculateSyncedPitch(
        slave.track.bpm,
        masterEffectiveBpm,
        slave.pitchRange
      );

      djAudioEngine.setPitch(slaveId, synced.pitchPercent);
      djAudioEngine.syncPhaseTo(slaveId, masterId);

      if (slaveId === 'A') {
        setDeckA((p) => ({
          ...p,
          pitchPercent: synced.pitchPercent,
          syncEnabled: true,
          isMaster: false,
        }));
        setDeckB((p) => ({ ...p, isMaster: true }));
      } else {
        setDeckB((p) => ({
          ...p,
          pitchPercent: synced.pitchPercent,
          syncEnabled: true,
          isMaster: false,
        }));
        setDeckA((p) => ({ ...p, isMaster: true }));
      }

      showNotice(
        `SYNC activado: Plato ${slaveId} igualado a ${synced.effectiveBpm.toFixed(1)} BPM (${synced.pitchPercent >= 0 ? '+' : ''}${synced.pitchPercent}%)`
      );
    },
    [deckA, deckB, showNotice]
  );

  const handleUpdateChannel = useCallback(
    (deckId: DeckId, patch: Partial<ChannelMixerState>) => {
      setMixer((prev) => ({
        ...prev,
        [deckId === 'A' ? 'chA' : 'chB']: {
          ...prev[deckId === 'A' ? 'chA' : 'chB'],
          ...patch,
        },
      }));
    },
    []
  );

  const handleUpdateMixer = useCallback((patch: Partial<MixerState>) => {
    setMixer((prev) => ({ ...prev, ...patch }));
  }, []);

  const applySession = useCallback(
    (session: MixSession, uploadedBuffer?: AudioBuffer | null) => {
      if (uploadedBuffer) {
        sessionBuffersRef.current.set(session.id, uploadedBuffer);
      }
      setActiveSession(session);
      setHistory((prev) => [session, ...prev.filter((item) => item.id !== session.id)].slice(0, 12));

      if (session.tracks[0]) {
        void handleLoadTrackToDeck('A', session.tracks[0], uploadedBuffer);
      }
      if (session.tracks[1]) {
        void handleLoadTrackToDeck('B', session.tracks[1], uploadedBuffer);
      }
    },
    [handleLoadTrackToDeck]
  );

  const handleAnalyzeUrl = useCallback(
    async (url: string, extraContext?: string) => {
      setIsAnalyzing(true);
      setAnalyzeError(null);
      try {
        const res = await fetch('/api/analyze-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url, extraContext }),
        });
        const data = await parseApiJson<{ session?: MixSession; error?: string }>(res);
        if (!res.ok || !data.session) {
          throw new Error(data.error || 'No se pudo analizar la sesión.');
        }
        applySession(data.session);
        showNotice(`Tracklist extraída: ${data.session.tracks.length} temas listos para cabina`);
      } catch (err) {
        setAnalyzeError(
          err instanceof Error ? err.message : 'Error de conexión al analizar el enlace.'
        );
      } finally {
        setIsAnalyzing(false);
      }
    },
    [applySession, showNotice]
  );

  const handleCancelAnalysis = useCallback(() => {
    analysisAbortRef.current?.abort();
    analysisAbortRef.current = null;
    setIsAnalyzing(false);
    setAnalysisProgress(null);
    showNotice('Análisis cancelado');
  }, [showNotice]);

  const handleUploadSessionFile = useCallback(
    async (file: File, extraContext?: string) => {
      analysisAbortRef.current?.abort();
      const controller = new AbortController();
      analysisAbortRef.current = controller;

      setIsAnalyzing(true);
      setAnalyzeError(null);
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      setAnalysisProgress({
        percent: 5,
        label: `Preparando "${file.name}" (${sizeMb} MB)...`,
        detail: 'Sin límite de tamaño: dividiendo en bloques ligeros (< 480 KB) cada ~2 min',
      });

      try {
        // Decode full AudioBuffer into clean 16 kHz WAV windows when safe:
        // - MP3 & WAV > 45 MB use streaming header-preserving slicing (zero RAM spike, works up to 2 GB).
        // - Container formats (M4A, MP4, AAC, FLAC, OGG, AIFF) cannot be raw byte-sliced mid-file without
        //   losing container headers, so allow browser decode up to 160 MB for crisp 16 kHz ACRCloud WAV chunks.
        let decodedBuffer: AudioBuffer | null = null;
        const lowerFileName = file.name.toLowerCase();
        const isStreamSliceableFormat =
          lowerFileName.endsWith('.mp3') ||
          lowerFileName.endsWith('.wav') ||
          file.type === 'audio/mpeg' ||
          file.type === 'audio/mp3' ||
          file.type === 'audio/wav' ||
          file.type === 'audio/x-wav';
        const maxDecodeBytes = isStreamSliceableFormat ? 45 * 1024 * 1024 : 160 * 1024 * 1024;

        if (file.size <= maxDecodeBytes) {
          try {
            setAnalysisProgress({
              percent: 9,
              label: `Decodificando audio para cabina y huella acústica (${sizeMb} MB)...`,
              detail: 'Preparando tramos WAV 16 kHz limpios y detección física de BPM',
            });
            decodedBuffer = await djAudioEngine.decodeAudioFile(file);
          } catch {
            decodedBuffer = null;
          }
        }

        if (controller.signal.aborted) return;

        const { durationSec, chunks } = await extractAudioChunksFromFile(
          file,
          decodedBuffer,
          (statusMsg) => {
            setAnalysisProgress({
              percent: 14,
              label: statusMsg,
              detail: `${file.name} (${sizeMb} MB)`,
            });
          }
        );

        if (controller.signal.aborted) return;

        if (chunks.length === 0) {
          throw new Error('No se pudieron generar fragmentos de audio válidos de este archivo.');
        }

        // Stage A: Sequential (or 2x with fingerprinting) proxy-safe chunk upload with 45s timeout, retries & JSON base64 fallback
        const collectedCandidates: ChunkTrackCandidate[] = [];
        let completedChunks = 0;
        let lastChunkError: string | null = null;
        let fingerprintDiagnostic: string | null = null;
        let serverFingerprintProvider: string | null = fingerprintProvider;
        let nextIdx = 0;
        const concurrency = fingerprintProvider ? Math.min(2, chunks.length) : 1;

        const sendSingleChunk = async (
          chunk: (typeof chunks)[number],
          useJsonFallback: boolean
        ) => {
          const timeoutController = new AbortController();
          const timeoutId = window.setTimeout(() => timeoutController.abort(), 45000);
          const onParentAbort = () => timeoutController.abort();
          controller.signal.addEventListener('abort', onParentAbort, { once: true });

          try {
            let res: Response;
            if (useJsonFallback) {
              const compactBlob =
                chunk.blob.size > 420 * 1024
                  ? chunk.blob.slice(0, 420 * 1024, chunk.mimeType)
                  : chunk.blob;
              const audioBase64 = await blobToBase64(compactBlob);
              res = await fetch('/api/analyze-audio-chunk', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: timeoutController.signal,
                body: JSON.stringify({
                  audioBase64,
                  mimeType: chunk.mimeType,
                  windowStartSec: chunk.startSec,
                  windowEndSec: chunk.endSec,
                  totalDurationSec: durationSec,
                  chunkIndex: chunk.index,
                  totalChunks: chunks.length,
                  fileName: file.name,
                  extraContext,
                  detectedBpm: chunk.detectedBpm,
                }),
              });
            } else {
              const formData = new FormData();
              formData.append('audio', chunk.blob, chunk.fileName);
              formData.append('windowStartSec', String(chunk.startSec));
              formData.append('windowEndSec', String(chunk.endSec));
              formData.append('totalDurationSec', String(durationSec));
              formData.append('chunkIndex', String(chunk.index));
              formData.append('totalChunks', String(chunks.length));
              formData.append('fileName', file.name);
              if (extraContext) formData.append('extraContext', extraContext);
              if (chunk.detectedBpm) formData.append('detectedBpm', String(chunk.detectedBpm));

              res = await fetch('/api/analyze-audio-chunk', {
                method: 'POST',
                body: formData,
                signal: timeoutController.signal,
              });
            }

            const data = await parseApiJson<{
              tracks?: ChunkTrackCandidate[];
              fingerprintProvider?: string | null;
              fingerprintDiagnostic?: string | null;
              error?: string;
            }>(res);
            return { ok: res.ok, status: res.status, data };
          } finally {
            window.clearTimeout(timeoutId);
            controller.signal.removeEventListener('abort', onParentAbort);
          }
        };

        const processChunk = async (chunkIdx: number) => {
          const chunk = chunks[chunkIdx];
          if (controller.signal.aborted) return;

          let succeeded = false;
          for (let attempt = 0; attempt < 3 && !controller.signal.aborted; attempt++) {
            const useJson = attempt >= 1;
            try {
              const result = await sendSingleChunk(chunk, useJson);
              if (result.data.fingerprintProvider !== undefined) {
                serverFingerprintProvider = result.data.fingerprintProvider;
              }
              if (result.data.fingerprintDiagnostic && !fingerprintDiagnostic) {
                fingerprintDiagnostic = result.data.fingerprintDiagnostic;
              }
              if (result.ok && Array.isArray(result.data.tracks)) {
                collectedCandidates.push(...result.data.tracks);
                succeeded = true;
                break;
              }
              lastChunkError =
                result.data.error || `Error HTTP ${result.status} en tramo ${chunk.index + 1}`;
              if (
                result.status !== 413 &&
                result.status !== 429 &&
                result.status !== 502 &&
                result.status !== 503 &&
                result.status !== 504
              ) {
                break;
              }
            } catch (err) {
              if (controller.signal.aborted) return;
              lastChunkError =
                err instanceof Error ? err.message : `Error de red en tramo ${chunk.index + 1}`;
            }

            if (attempt < 2) {
              await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
            }
          }

          completedChunks += 1;
          const pct = 16 + Math.round((completedChunks / chunks.length) * 68);
          setAnalysisProgress({
            percent: pct,
            label: `Analizando tramo ${completedChunks}/${chunks.length} (${formatTimestamp(chunk.startSec)} – ${formatTimestamp(chunk.endSec)})`,
            detail: `${collectedCandidates.length} detecciones acumuladas${!succeeded && lastChunkError ? ' · reintentando red' : ''}${chunk.detectedBpm ? ` · ~${chunk.detectedBpm} BPM medidos` : ''}`,
          });
        };

        const workers = Array.from({ length: concurrency }, async () => {
          while (!controller.signal.aborted) {
            const current = nextIdx++;
            if (current >= chunks.length) break;
            await processChunk(current);
          }
        });
        await Promise.all(workers);

        if (controller.signal.aborted) return;

        const mergedCandidates = mergeAnalyzedTrackChunks(collectedCandidates);
        if (mergedCandidates.length === 0) {
          throw new Error(
            fingerprintDiagnostic ||
              lastChunkError ||
              'No se pudieron identificar temas en los tramos de este archivo.'
          );
        }

        // Stage B: Cross-verify titles, remixes, lyrics, labels & BPM via Google Search Grounding (with local fallback)
        setAnalysisProgress({
          percent: 88,
          label: `Verificando ${mergedCandidates.length} temas en Beatport, Discogs y 1001Tracklists...`,
          detail: 'Confirmando títulos exactos, remixes, sellos discográficos y claves armónicas',
        });

        let finalSession: MixSession | null = null;
        try {
          const verifyRes = await fetch('/api/verify-tracks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              fileName: file.name,
              extraContext,
              totalDurationSec: durationSec,
              candidates: mergedCandidates,
            }),
          });

          const verifyData = await parseApiJson<{
            session?: MixSession;
            error?: string;
          }>(verifyRes);
          if (verifyRes.ok && verifyData.session) {
            finalSession = verifyData.session;
          }
        } catch {
          // Fall back gracefully to Stage A candidates if verification times out
        }

        if (!finalSession) {
          finalSession = buildLocalSessionFromCandidates(file.name, durationSec, mergedCandidates);
        }

        setAnalysisProgress({
          percent: 100,
          label: 'Tracklist verificada y cargada en cabina',
        });

        applySession(finalSession, decodedBuffer);
        const verifiedHits = mergedCandidates.filter((c) => Boolean(c.fingerprintProvider)).length;
        if (fingerprintDiagnostic && verifiedHits === 0) {
          setAnalyzeError(fingerprintDiagnostic);
          showNotice(`Sesión cargada, pero ACRCloud devolvió un aviso: revisa la configuración.`);
        } else if (!serverFingerprintProvider && verifiedHits === 0) {
          setAnalyzeError(
            'Este servidor no tiene activo el reconocimiento acústico tipo Shazam (ACRCloud/AudD). Para acertar canciones en sesiones MP3/WAV propias, usa tu enlace de Vercel tras hacer Redeploy con ACRCLOUD_HOST, ACRCLOUD_ACCESS_KEY y ACRCLOUD_ACCESS_SECRET.'
          );
          showNotice(
            `Sesión "${file.name}" cargada en cabina (sin motor Shazam activo en este servidor).`
          );
        } else if (verifiedHits > 0) {
          showNotice(
            `Sesión "${file.name}" (${sizeMb} MB): ${verifiedHits}/${finalSession.tracks.length} temas verificados por huella acústica`
          );
        } else {
          showNotice(
            `Sesión "${file.name}" (${sizeMb} MB) analizada: ${finalSession.tracks.length} temas listos`
          );
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setAnalyzeError(
          err instanceof Error ? err.message : 'Error al subir y analizar el audio.'
        );
      } finally {
        if (analysisAbortRef.current === controller) {
          analysisAbortRef.current = null;
        }
        setIsAnalyzing(false);
        setAnalysisProgress(null);
      }
    },
    [applySession, fingerprintProvider, showNotice]
  );

  const handleToggleSaveTrack = useCallback(
    (track: TrackItem) => {
      setCrate((prev) => {
        const exists = prev.some((e) => e.track.id === track.id);
        if (exists) {
          return prev.filter((e) => e.track.id !== track.id);
        }
        return [
          {
            track,
            sessionTitle: activeSession.title,
            savedAt: new Date().toISOString(),
          },
          ...prev,
        ];
      });
    },
    [activeSession.title]
  );

  const handleJumpToPracticeMark = useCallback(
    (outgoingDeckId: DeckId) => {
      const incomingDeckId: DeckId = outgoingDeckId === 'A' ? 'B' : 'A';
      const outDeck = outgoingDeckId === 'A' ? deckA : deckB;
      const inDeck = incomingDeckId === 'A' ? deckA : deckB;
      if (!outDeck.track || !inDeck.track) return;

      const outBpm = calculateEffectiveBpm(outDeck.track.bpm, outDeck.pitchPercent);
      const markers = computeMixCueMarkers(outDeck.track, outDeck.duration, outBpm);
      const synced = calculateSyncedPitch(inDeck.track.bpm, outBpm, inDeck.pitchRange);

      // Pause & rewind incoming deck to 0, auto-sync its BPM, and place outgoing 16 beats before SOLTAR mark
      djAudioEngine.setPlaying(incomingDeckId, false);
      djAudioEngine.seek(incomingDeckId, 0);
      djAudioEngine.setPitch(incomingDeckId, synced.pitchPercent);

      djAudioEngine.seek(outgoingDeckId, markers.practiceLeadInSec);
      djAudioEngine.setPlaying(outgoingDeckId, true);

      setLastDropFeedback(null);
      setMixer((prev) => ({
        ...prev,
        crossfader: outgoingDeckId === 'A' ? -0.25 : 0.25,
        chA: { ...prev.chA, eqLow: 0, volume: 0.88 },
        chB: { ...prev.chB, eqLow: 0, volume: 0.88 },
      }));

      const setOut = outgoingDeckId === 'A' ? setDeckA : setDeckB;
      const setIn = incomingDeckId === 'A' ? setDeckA : setDeckB;

      setOut((prev) => ({
        ...prev,
        currentTime: markers.practiceLeadInSec,
        isPlaying: true,
        isMaster: true,
      }));
      setIn((prev) => ({
        ...prev,
        currentTime: 0,
        isPlaying: false,
        pitchPercent: synced.pitchPercent,
        syncEnabled: true,
        isMaster: false,
      }));

      showNotice(
        `Práctica lista: cuenta 16 beats y suelta Deck ${incomingDeckId} en la marca naranja (${formatTimestamp(markers.mixOutSec)})`
      );
    },
    [deckA, deckB, showNotice]
  );

  const handlePracticeTransition = useCallback(
    async (trackA: TrackItem, trackB: TrackItem) => {
      setCoachEnabled(true);
      setLastDropFeedback(null);

      await handleLoadTrackToDeck('A', trackA);
      await handleLoadTrackToDeck('B', trackB);

      const markers = computeMixCueMarkers(trackA, 240, trackA.bpm);
      const synced = calculateSyncedPitch(trackB.bpm, trackA.bpm, 16);

      djAudioEngine.setPlaying('B', false);
      djAudioEngine.seek('B', 0);
      djAudioEngine.setPitch('B', synced.pitchPercent);

      djAudioEngine.seek('A', markers.practiceLeadInSec);
      djAudioEngine.setPlaying('A', false);

      setDeckA((prev) => ({
        ...prev,
        track: trackA,
        currentTime: markers.practiceLeadInSec,
        isPlaying: false,
        isMaster: true,
        pitchPercent: 0,
        syncEnabled: false,
      }));
      setDeckB((prev) => ({
        ...prev,
        track: trackB,
        currentTime: 0,
        isPlaying: false,
        isMaster: false,
        pitchPercent: synced.pitchPercent,
        syncEnabled: true,
      }));

      setMixer((prev) => ({
        ...prev,
        crossfader: -0.2,
        chA: { ...prev.chA, eqLow: 0, volume: 0.88 },
        chB: { ...prev.chB, eqLow: 0, volume: 0.88 },
      }));

      const el = document.getElementById('cabina');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });

      showNotice(
        `Transición cargada: "${trackA.title}" → "${trackB.title}" (pulsa PLAY en Deck A y suelta B en la marca)`
      );
    },
    [handleLoadTrackToDeck, showNotice]
  );

  const { user, saveSession } = useAuth();
  const [isTutorialModalOpen, setIsTutorialModalOpen] = useState(false);
  const [accountModalState, setAccountModalState] = useState<{
    open: boolean;
    tab: 'saved' | 'admin';
  }>({ open: false, tab: 'saved' });
  const [isSavingCloud, setIsSavingCloud] = useState(false);

  const handleSaveCurrentSessionToCloud = useCallback(async () => {
    if (!user) {
      setAccountModalState({ open: true, tab: 'saved' });
      showNotice('Regístrate o entra con Google para guardar tus trackeos en la nube.');
      return;
    }
    setIsSavingCloud(true);
    try {
      const savedId = await saveSession(activeSession);
      if (savedId) {
        showNotice(`¡Trackeo "${activeSession.title}" guardado en tu cuenta Google!`);
      }
    } catch {
      showNotice('No se pudo guardar el trackeo en la nube. Inténtalo de nuevo.');
    } finally {
      setIsSavingCloud(false);
    }
  }, [activeSession, saveSession, showNotice, user]);

  const handleNavigate = (sectionId: string) => {
    setActiveSection(sectionId);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#121218] text-[#F4F4F8]">
      <Header
        activeSection={activeSection}
        crateCount={crate.length}
        onNavigate={handleNavigate}
        onOpenUpload={() => {
          setInputMode('upload');
          handleNavigate('analizador');
        }}
        onOpenHorizontalBooth={() => setIsHorizontalBoothOpen(true)}
        onOpenTutorialModal={() => setIsTutorialModalOpen(true)}
        onOpenAccountModal={(tab = 'saved') => setAccountModalState({ open: true, tab })}
      />

      <main>
        {/* Top Analyzer Hero (Charcoal Gray + Electric Violet + Acid Lime + Neon Underground Logo) */}
        <MixAnalyzerBar
          mode={inputMode}
          onModeChange={setInputMode}
          isAnalyzing={isAnalyzing}
          analysisProgress={analysisProgress}
          analyzeError={analyzeError}
          activeSession={activeSession}
          fingerprintProvider={fingerprintProvider}
          onAnalyzeUrl={handleAnalyzeUrl}
          onUploadSessionFile={handleUploadSessionFile}
          onCancelAnalysis={handleCancelAnalysis}
          onSelectDemoSession={(demo) => applySession(demo)}
          onClearError={() => setAnalyzeError(null)}
          onOpenTutorialModal={() => setIsTutorialModalOpen(true)}
          onSaveSessionToCloud={() => void handleSaveCurrentSessionToCloud()}
          isSavingCloud={isSavingCloud}
        />

        <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-5 sm:px-6 lg:px-8">
          {/* Pro DJ Booth: Unified single-screen djay PRO-style Technics SL-1210 / Pioneer CDJ-3000 Console */}
          <section
            id="cabina"
            onPointerDown={() => djAudioEngine.warmUp()}
            className="scroll-mt-14 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-2">
                  <Disc3 className="h-4 w-4 text-[#CCFF00]" aria-hidden="true" />
                  <h2 className="font-[Oswald] text-lg font-bold tracking-tight text-white sm:text-xl">
                    {hardwareMode === 'pioneer'
                      ? 'CABINA UNDERGROUND · PIONEER CDJ-3000 & DJM-A9'
                      : 'CABINA UNDERGROUND · PLATOS TECHNICS & MESA PRO'}
                  </h2>
                </div>

                {/* Hardware Rig Switcher */}
                <div
                  role="tablist"
                  aria-label="Elegir equipo de cabina DJ"
                  className="inline-flex max-w-full flex-wrap items-center rounded-lg border border-[#9D4EDD]/35 bg-[#1B1B24] p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    data-testid="hardware-mode-technics"
                    aria-selected={hardwareMode === 'technics'}
                    onClick={() => {
                      setHardwareMode('technics');
                      showNotice('Modo Platos Technics SL-1210 activado');
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold transition-all ${
                      hardwareMode === 'technics'
                        ? 'bg-[#CCFF00] text-[#121218] shadow-sm'
                        : 'text-neutral-300 hover:text-white'
                    }`}
                  >
                    <Disc3 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Platos Technics</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-testid="hardware-mode-pioneer"
                    aria-selected={hardwareMode === 'pioneer'}
                    onClick={() => {
                      setHardwareMode('pioneer');
                      showNotice('Modo Mesa Pioneer CDJ-3000 + DJM-A9 activado');
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold transition-all ${
                      hardwareMode === 'pioneer'
                        ? 'bg-[#9D4EDD] text-white shadow-sm'
                        : 'text-neutral-300 hover:text-white'
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Pioneer CDJ-3000 / DJM-A9</span>
                  </button>
                </div>

                {/* 1-Tap Fullscreen Horizontal Booth (especially helpful on iPhone & Android!) */}
                <button
                  type="button"
                  data-testid="open-horizontal-booth-btn"
                  onClick={() => setIsHorizontalBoothOpen(true)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#CCFF00]/60 bg-[#CCFF00]/12 px-2.5 py-1 text-xs font-bold text-[#CCFF00] transition-colors hover:bg-[#CCFF00]/22"
                >
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cabina Horizontal (Pantalla Completa)</span>
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs text-neutral-400">
                {boothNotice ? (
                  <span role="status" className="font-semibold text-[#CCFF00]">
                    {boothNotice}
                  </span>
                ) : (
                  <span className="hidden xl:inline">
                    Arrastra temas a Deck A / B · Todo visible a la misma altura
                  </span>
                )}
              </div>
            </div>

            {/* Beginner DJ Mix Coach */}
            <MixCoachBar
              enabled={coachEnabled}
              onToggleEnabled={() => setCoachEnabled((v) => !v)}
              deckA={deckA}
              deckB={deckB}
              mixer={mixer}
              lastDropFeedback={lastDropFeedback}
              onJumpToPracticeMark={handleJumpToPracticeMark}
              onSyncDeck={handleSyncDeck}
              onReleaseIncomingDeck={(incomingDeck) => handleTogglePlay(incomingDeck)}
            />

            {/* Keep true horizontal djay PRO layout inside a contained horizontal scroll viewport */}
            <div className="w-full max-w-full overflow-x-auto overscroll-x-contain pb-1">
              <DjayConsole
                hardwareMode={hardwareMode}
                deckA={deckA}
                deckB={deckB}
                mixer={mixer}
                vuLevels={vuLevels}
                coachEnabled={coachEnabled}
                onTogglePlay={handleTogglePlay}
                onPitchChange={handlePitchChange}
                onResetPitch={handleResetPitch}
                onTogglePitchRange={handleTogglePitchRange}
                onPitchBend={handlePitchBend}
                onTempBend={handleTempBend}
                onSeek={handleSeek}
                onHotCue={handleHotCue}
                onClearHotCue={handleClearHotCue}
                onToggleLoop={handleToggleLoop}
                onSyncDeck={handleSyncDeck}
                onSetMasterDeck={handleSetMasterDeck}
                onUpdateChannel={handleUpdateChannel}
                onUpdateMixer={handleUpdateMixer}
                onDropTrack={(id, track) => void handleLoadTrackToDeck(id, track)}
                onLoadLocalAudio={(id, file) => void handleLoadLocalAudioOnDeck(id, file)}
              />
            </div>
          </section>

          {/* Session Energy & BPM Curve + Camelot Reference */}
          <SessionEnergyChart
            session={activeSession}
            deckATrackId={deckA.track?.id}
            deckBTrackId={deckB.track?.id}
            onLoadTrack={(deckId, track) => void handleLoadTrackToDeck(deckId, track)}
          />

          {/* Tracklist Breakdown Table */}
          <TracklistTable
            session={activeSession}
            isLoading={isAnalyzing}
            deckATrack={deckA.track}
            deckBTrack={deckB.track}
            savedTrackIds={savedTrackIds}
            onLoadTrack={(deckId, track) => void handleLoadTrackToDeck(deckId, track)}
            onPracticeTransition={(a, b) => void handlePracticeTransition(a, b)}
            onToggleSaveTrack={handleToggleSaveTrack}
            onSaveSessionToCloud={() => void handleSaveCurrentSessionToCloud()}
            isSavingCloud={isSavingCloud}
            isCloudLoggedIn={Boolean(user)}
          />

          {/* Saved Crate & Session History */}
          <CrateSection
            crate={crate}
            history={history}
            activeSessionId={activeSession.id}
            onLoadTrack={(deckId, track) => void handleLoadTrackToDeck(deckId, track)}
            onRemoveCrateTrack={(trackId) =>
              setCrate((prev) => prev.filter((item) => item.track.id !== trackId))
            }
            onSelectSession={(session) => applySession(session)}
          />
        </div>
      </main>

      <footer className="mt-10 border-t border-[#9D4EDD]/25 bg-[#121218] py-6">
        <div className="mx-auto flex max-w-[1440px] flex-col items-center justify-between gap-4 px-4 text-xs text-neutral-400 sm:flex-row sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <span className="neon-underground-ring flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border border-[#CCFF00] bg-[#14121E]">
              <img
                src="/assets/aistudio/logounderatomico2_1b8749d2.jpeg"
                alt="Underground DJ Community"
                referrerPolicy="no-referrer"
                className="neon-underground-svg h-full w-full rounded-full object-contain mix-blend-screen"
              />
            </span>
            <span className="font-[Oswald] text-sm font-bold tracking-wider text-white">
              UNDERGROUND <span className="text-[#CCFF00]">DJ</span>{' '}
              <span className="text-[#C084FC]">COMMUNITY</span>
            </span>
          </div>
          <p>
            Tus primeros pasos en cabina · Extractor de tracklists, platos Technics SL-1210 y Pioneer CDJ-3000.
          </p>
        </div>
      </footer>
      <HorizontalBoothModal
        open={isHorizontalBoothOpen}
        onClose={() => setIsHorizontalBoothOpen(false)}
        hardwareMode={hardwareMode}
        onChangeHardwareMode={(mode) => {
          setHardwareMode(mode);
          showNotice(
            mode === 'pioneer'
              ? 'Modo Mesa Pioneer CDJ-3000 + DJM-A9 activado'
              : 'Modo Platos Technics SL-1210 activado'
          );
        }}
        session={activeSession}
        deckA={deckA}
        deckB={deckB}
        mixer={mixer}
        vuLevels={vuLevels}
        coachEnabled={coachEnabled}
        onToggleCoach={() => setCoachEnabled((v) => !v)}
        onJumpToPracticeMark={handleJumpToPracticeMark}
        onPracticeTransition={(a, b) => void handlePracticeTransition(a, b)}
        onTogglePlay={handleTogglePlay}
        onPitchChange={handlePitchChange}
        onResetPitch={handleResetPitch}
        onTogglePitchRange={handleTogglePitchRange}
        onPitchBend={handlePitchBend}
        onTempBend={handleTempBend}
        onSeek={handleSeek}
        onHotCue={handleHotCue}
        onClearHotCue={handleClearHotCue}
        onToggleLoop={handleToggleLoop}
        onSyncDeck={handleSyncDeck}
        onSetMasterDeck={handleSetMasterDeck}
        onUpdateChannel={handleUpdateChannel}
        onUpdateMixer={handleUpdateMixer}
        onLoadTrack={(id, track) => void handleLoadTrackToDeck(id, track)}
        onLoadLocalAudio={(id, file) => void handleLoadLocalAudioOnDeck(id, file)}
      />

      <TutorialMediaModal
        isOpen={isTutorialModalOpen}
        onClose={() => setIsTutorialModalOpen(false)}
      />

      <SavedSessionsModal
        isOpen={accountModalState.open}
        initialTab={accountModalState.tab}
        activeSession={activeSession}
        onClose={() => setAccountModalState((prev) => ({ ...prev, open: false }))}
        onLoadSession={(saved) => {
          applySession(saved);
          showNotice(`Sesión "${saved.title}" cargada desde tu nube Google.`);
        }}
      />

      <OfflineIndicator />
    </div>
  );
}
