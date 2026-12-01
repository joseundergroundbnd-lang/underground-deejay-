import type { DeckState, MixerState, TrackItem } from '../types/dj.js';
import { calculateEffectiveBpm, getHarmonicCompatibility } from './djMath.js';

export interface MusicalScaleInfo {
  camelot: string;
  shortKey: string; // e.g. "Am", "C#m", "Gb"
  spanishName: string; // e.g. "La menor"
}

const CAMELOT_SCALE_MAP: Record<string, MusicalScaleInfo> = {
  '1A': { camelot: '1A', shortKey: 'Abm', spanishName: 'La♭ menor' },
  '2A': { camelot: '2A', shortKey: 'Ebm', spanishName: 'Mi♭ menor' },
  '3A': { camelot: '3A', shortKey: 'Bbm', spanishName: 'Si♭ menor' },
  '4A': { camelot: '4A', shortKey: 'Fm', spanishName: 'Fa menor' },
  '5A': { camelot: '5A', shortKey: 'Cm', spanishName: 'Do menor' },
  '6A': { camelot: '6A', shortKey: 'Gm', spanishName: 'Sol menor' },
  '7A': { camelot: '7A', shortKey: 'Dm', spanishName: 'Re menor' },
  '8A': { camelot: '8A', shortKey: 'Am', spanishName: 'La menor' },
  '9A': { camelot: '9A', shortKey: 'Em', spanishName: 'Mi menor' },
  '10A': { camelot: '10A', shortKey: 'Bm', spanishName: 'Si menor' },
  '11A': { camelot: '11A', shortKey: 'F#m', spanishName: 'Fa♯ menor' },
  '12A': { camelot: '12A', shortKey: 'C#m', spanishName: 'Do♯ menor' },
  '1B': { camelot: '1B', shortKey: 'B', spanishName: 'Si mayor' },
  '2B': { camelot: '2B', shortKey: 'Gb', spanishName: 'Sol♭ mayor' },
  '3B': { camelot: '3B', shortKey: 'Db', spanishName: 'Re♭ mayor' },
  '4B': { camelot: '4B', shortKey: 'Ab', spanishName: 'La♭ mayor' },
  '5B': { camelot: '5B', shortKey: 'Eb', spanishName: 'Mi♭ mayor' },
  '6B': { camelot: '6B', shortKey: 'Bb', spanishName: 'Si♭ mayor' },
  '7B': { camelot: '7B', shortKey: 'F', spanishName: 'Fa mayor' },
  '8B': { camelot: '8B', shortKey: 'C', spanishName: 'Do mayor' },
  '9B': { camelot: '9B', shortKey: 'G', spanishName: 'Sol mayor' },
  '10B': { camelot: '10B', shortKey: 'D', spanishName: 'Re mayor' },
  '11B': { camelot: '11B', shortKey: 'A', spanishName: 'La mayor' },
  '12B': { camelot: '12B', shortKey: 'E', spanishName: 'Mi mayor' },
};

export function camelotToMusicalScale(
  camelotKey?: string,
  explicitMusicalKey?: string
): MusicalScaleInfo {
  const normalized = (camelotKey || '8A').trim().toUpperCase();
  const found = CAMELOT_SCALE_MAP[normalized];
  if (found) return found;
  return {
    camelot: normalized || '8A',
    shortKey: explicitMusicalKey?.trim() || 'Am',
    spanishName: explicitMusicalKey?.trim() || 'La menor',
  };
}

export interface MixCueMarkers {
  beatSec: number;
  barSec: number;
  mixInSec: number; // Phrase-aligned start point of incoming track
  mixOutSec: number; // Exact "SOLTAR OTRO TEMA" marker on outgoing track
  practiceLeadInSec: number; // 16 beats (4 bars) before mixOutSec for instant practice
  bassSwapSec: number; // 16 beats after mixOutSec: swap LOW EQ
  fadeOutSec: number; // 32 beats after mixOutSec: fade outgoing deck out
}

/**
 * Computes phrase-quantized DJ transition markers (mix-out drop cue, bass swap, fade out)
 * for any track so beginners see exactly when to release the incoming deck.
 */
export function computeMixCueMarkers(
  track: TrackItem | null,
  durationSec = 240,
  effectiveBpmOverride?: number
): MixCueMarkers {
  const bpm =
    effectiveBpmOverride && effectiveBpmOverride > 40
      ? effectiveBpmOverride
      : track?.bpm && track.bpm > 40
        ? track.bpm
        : 128;

  const safeDuration = Math.max(45, durationSec || 240);
  const beatSec = 60 / bpm;
  const barSec = beatSec * 4;
  const phrase8Bars = barSec * 8; // 32 beats

  // Pick a musical 8-bar phrase around 68% of the track so there's ample room for a 32-beat blend
  const targetMixOut = safeDuration * 0.68;
  const quantizedPhrases = Math.max(2, Math.round(targetMixOut / phrase8Bars));
  let mixOutSec = Math.round(quantizedPhrases * phrase8Bars * 10) / 10;

  // Ensure at least 36 beats remain after mixOutSec and at least 16 beats before it
  const maxMixOut = Math.max(barSec * 4, safeDuration - barSec * 9);
  if (mixOutSec > maxMixOut) {
    mixOutSec = Math.round(Math.max(barSec * 4, Math.floor(maxMixOut / (barSec * 4)) * (barSec * 4)) * 10) / 10;
  }

  const practiceLeadInSec = Math.max(0, Math.round((mixOutSec - barSec * 4) * 10) / 10);
  const bassSwapSec = Math.min(safeDuration - 2, Math.round((mixOutSec + barSec * 4) * 10) / 10);
  const fadeOutSec = Math.min(safeDuration - 1, Math.round((mixOutSec + barSec * 8) * 10) / 10);

  return {
    beatSec,
    barSec,
    mixInSec: 0,
    mixOutSec,
    practiceLeadInSec,
    bassSwapSec,
    fadeOutSec,
  };
}

export type MixCoachPhase =
  | 'idle'
  | 'sync_needed'
  | 'wait_for_mark'
  | 'drop_now'
  | 'bass_swap'
  | 'fade_out'
  | 'mix_done';

export interface MixCoachAdvice {
  phase: MixCoachPhase;
  outgoingDeck: 'A' | 'B';
  incomingDeck: 'A' | 'B';
  stepNumber: number;
  totalSteps: number;
  headline: string;
  detail: string;
  beatsToDrop: number;
  secondsToDrop: number;
  progressToDrop: number; // 0..1 when approaching mixOutSec
  isDropWindow: boolean;
  harmonicSummary: string;
  harmonicCompatible: boolean;
}

/**
 * Evaluates live playback state of Deck A, Deck B, and Mixer to produce
 * beginner-friendly step-by-step DJ coaching ("como si no supiera pinchar").
 */
export function evaluateMixCoachStep(
  deckA: DeckState,
  deckB: DeckState,
  mixer: MixerState
): MixCoachAdvice {
  // Determine which deck is currently leading (outgoing) and which is waiting to drop (incoming)
  const outgoingDeck: 'A' | 'B' =
    deckB.isPlaying && !deckA.isPlaying ? 'B' : 'A';
  const incomingDeck: 'A' | 'B' = outgoingDeck === 'A' ? 'B' : 'A';
  const outDeck = outgoingDeck === 'A' ? deckA : deckB;
  const inDeck = incomingDeck === 'A' ? deckA : deckB;

  const harmonic =
    deckA.track && deckB.track
      ? getHarmonicCompatibility(deckA.track.camelotKey, deckB.track.camelotKey)
      : null;
  const harmonicSummary = harmonic ? harmonic.label : 'Carga dos temas';
  const harmonicCompatible = harmonic ? harmonic.compatible : true;

  if (!deckA.track || !deckB.track) {
    return {
      phase: 'idle',
      outgoingDeck,
      incomingDeck,
      stepNumber: 1,
      totalSteps: 4,
      headline: 'Carga un tema en Deck A y otro en Deck B',
      detail: 'Pulsa "Practicar mezcla" en la tracklist o arrastra dos temas a los platos.',
      beatsToDrop: 0,
      secondsToDrop: 0,
      progressToDrop: 0,
      isDropWindow: false,
      harmonicSummary,
      harmonicCompatible,
    };
  }

  const bpmOut = calculateEffectiveBpm(outDeck.track!.bpm, outDeck.pitchPercent);
  const bpmIn = calculateEffectiveBpm(inDeck.track!.bpm, inDeck.pitchPercent);
  const bpmDiff = Math.abs(bpmOut - bpmIn);
  const markers = computeMixCueMarkers(outDeck.track, outDeck.duration, bpmOut);

  const deltaSec = markers.mixOutSec - outDeck.currentTime;
  const beatsToDrop = Math.round((deltaSec / markers.beatSec) * 10) / 10;

  // Step 1: BPM not matched yet
  if (bpmDiff > 0.35) {
    return {
      phase: 'sync_needed',
      outgoingDeck,
      incomingDeck,
      stepNumber: 1,
      totalSteps: 4,
      headline: `Paso 1: Pulsa SYNC en Deck ${incomingDeck} para igualar el ritmo`,
      detail: `Deck ${outgoingDeck} va a ${bpmOut.toFixed(1)} BPM y Deck ${incomingDeck} a ${bpmIn.toFixed(1)} BPM. Igualarlos evita que los bombos choquen.`,
      beatsToDrop: Math.max(0, beatsToDrop),
      secondsToDrop: Math.max(0, Math.round(deltaSec * 10) / 10),
      progressToDrop: 0,
      isDropWindow: false,
      harmonicSummary,
      harmonicCompatible,
    };
  }

  // Neither deck playing yet
  if (!deckA.isPlaying && !deckB.isPlaying) {
    return {
      phase: 'idle',
      outgoingDeck: 'A',
      incomingDeck: 'B',
      stepNumber: 2,
      totalSteps: 4,
      headline: `BPM clavado (${bpmOut.toFixed(1)}) · Pulsa PLAY en Deck A o "Practicar"`,
      detail: `Cuando la línea roja llegue a la marca naranja "SOLTAR B", pulsa PLAY en Deck B.`,
      beatsToDrop: Math.max(0, beatsToDrop),
      secondsToDrop: Math.max(0, Math.round(deltaSec * 10) / 10),
      progressToDrop: 0,
      isDropWindow: false,
      harmonicSummary,
      harmonicCompatible,
    };
  }

  // Outgoing is playing, incoming is NOT playing yet -> Guide exact release point!
  if (outDeck.isPlaying && !inDeck.isPlaying) {
    // Drop window: within 2 beats before to 4 beats after the marker
    if (beatsToDrop <= 2.2 && beatsToDrop >= -4.5) {
      return {
        phase: 'drop_now',
        outgoingDeck,
        incomingDeck,
        stepNumber: 2,
        totalSteps: 4,
        headline: `¡SOLTAR AHORA! Pulsa PLAY en Deck ${incomingDeck}`,
        detail: `Estás justo sobre la marca de frase perfecta (${markers.mixOutSec.toFixed(0)}s). Suelta Deck ${incomingDeck} al compás.`,
        beatsToDrop: Math.max(0, Math.round(beatsToDrop)),
        secondsToDrop: Math.max(0, Math.round(deltaSec * 10) / 10),
        progressToDrop: 1,
        isDropWindow: true,
        harmonicSummary,
        harmonicCompatible,
      };
    }

    if (beatsToDrop > 2.2) {
      const leadSpan = Math.max(1, markers.mixOutSec - markers.practiceLeadInSec);
      const progress = Math.max(
        0,
        Math.min(1, 1 - deltaSec / leadSpan)
      );
      const beatsRounded = Math.ceil(beatsToDrop);
      return {
        phase: 'wait_for_mark',
        outgoingDeck,
        incomingDeck,
        stepNumber: 2,
        totalSteps: 4,
        headline:
          beatsRounded <= 16
            ? `Prepárate: suelta Deck ${incomingDeck} en ${beatsRounded} beats`
            : `Escucha Deck ${outgoingDeck} · Marca "SOLTAR ${incomingDeck}" en ${Math.ceil(deltaSec)}s`,
        detail:
          beatsRounded <= 16
            ? `Cuenta al ritmo del bombo (${beatsRounded}...) y pulsa PLAY en Deck ${incomingDeck} cuando la marca naranja toque la línea roja.`
            : `Puedes pulsar "Ir a 16 beats antes" para practicar la entrada sin esperar.`,
        beatsToDrop: beatsRounded,
        secondsToDrop: Math.round(deltaSec * 10) / 10,
        progressToDrop: progress,
        isDropWindow: false,
        harmonicSummary,
        harmonicCompatible,
      };
    }

    // Past the marker without dropping
    return {
      phase: 'drop_now',
      outgoingDeck,
      incomingDeck,
      stepNumber: 2,
      totalSteps: 4,
      headline: `Marca superada · Pulsa PLAY en Deck ${incomingDeck} en el próximo golpe de bombo`,
      detail: `También puedes pulsar "Repetir entrada" para volver a 16 beats antes de la marca perfecta.`,
      beatsToDrop: 0,
      secondsToDrop: 0,
      progressToDrop: 1,
      isDropWindow: true,
      harmonicSummary,
      harmonicCompatible,
    };
  }

  // BOTH decks are playing -> Guide EQ Bass Swap & Crossfade!
  const outCh = outgoingDeck === 'A' ? mixer.chA : mixer.chB;
  const inCh = incomingDeck === 'A' ? mixer.chA : mixer.chB;
  const bassSwapped = outCh.eqLow <= -0.35 && inCh.eqLow >= -0.2;
  const fadedToIncoming =
    (incomingDeck === 'B' && (mixer.crossfader >= 0.55 || outCh.volume <= 0.25)) ||
    (incomingDeck === 'A' && (mixer.crossfader <= -0.55 || outCh.volume <= 0.25));

  if (fadedToIncoming) {
    return {
      phase: 'mix_done',
      outgoingDeck,
      incomingDeck,
      stepNumber: 4,
      totalSteps: 4,
      headline: `¡Mezcla completada! Deck ${incomingDeck} tiene el control de la pista`,
      detail: `Ya puedes parar Deck ${outgoingDeck} y cargar el siguiente tema de la tracklist para seguir la sesión.`,
      beatsToDrop: 0,
      secondsToDrop: 0,
      progressToDrop: 1,
      isDropWindow: false,
      harmonicSummary,
      harmonicCompatible,
    };
  }

  if (!bassSwapped) {
    return {
      phase: 'bass_swap',
      outgoingDeck,
      incomingDeck,
      stepNumber: 3,
      totalSteps: 4,
      headline: `Paso 3: Cambia los graves — baja LOW de CH${outgoingDeck === 'A' ? '1' : '2'} y sube VOL ${incomingDeck}`,
      detail: `En una mezcla limpia nunca suenan dos bombos a tope a la vez. Recorta el LOW del tema saliente mientras entra el nuevo.`,
      beatsToDrop: 0,
      secondsToDrop: 0,
      progressToDrop: 1,
      isDropWindow: false,
      harmonicSummary,
      harmonicCompatible,
    };
  }

  return {
    phase: 'fade_out',
    outgoingDeck,
    incomingDeck,
    stepNumber: 4,
    totalSteps: 4,
    headline: `Paso 4: Saca Deck ${outgoingDeck} — baja VOL ${outgoingDeck} o lleva el Crossfader hacia ${incomingDeck}`,
    detail: `Los graves ya están en Deck ${incomingDeck}. Baja suavemente el fader de volumen de Deck ${outgoingDeck} para cerrar la transición.`,
    beatsToDrop: 0,
    secondsToDrop: 0,
    progressToDrop: 1,
    isDropWindow: false,
    harmonicSummary,
    harmonicCompatible,
  };
}

/**
 * Scores how accurately the beginner released the incoming deck relative to mixOutSec.
 */
export function scoreDropTiming(
  outgoingTimeSec: number,
  mixOutSec: number,
  beatSec: number
): { accuracy: number; label: string } {
  const diffBeats = Math.abs(outgoingTimeSec - mixOutSec) / Math.max(0.2, beatSec);
  if (diffBeats <= 0.75) {
    return { accuracy: 99, label: '¡Clavada perfecta al compás! (99%)' };
  }
  if (diffBeats <= 2) {
    return { accuracy: 92, label: '¡Muy buena entrada en frase! (92%)' };
  }
  if (diffBeats <= 4) {
    return { accuracy: 80, label: 'Entrada correcta · ajusta un poco antes (80%)' };
  }
  return {
    accuracy: 65,
    label: 'Suelta justo cuando la marca naranja toque la línea roja',
  };
}
