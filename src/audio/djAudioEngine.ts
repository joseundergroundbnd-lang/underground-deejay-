import type { BeatFxType, DeckId, MixerState, TrackItem } from '../types/dj';
import {
  calculateEffectiveBpm,
  camelotToRootFreq,
  computeCrossfaderGains,
} from '../utils/djMath';

interface DeckChannelNodes {
  input: GainNode;
  trim: GainNode;
  eqLow: BiquadFilterNode;
  eqMid: BiquadFilterNode;
  eqHigh: BiquadFilterNode;
  filterLpf: BiquadFilterNode;
  filterHpf: BiquadFilterNode;
  fader: GainNode;
  xfade: GainNode;
  fxSend: GainNode;
  analyser: AnalyserNode;
}

interface DeckAudioRuntime {
  id: DeckId;
  nodes: DeckChannelNodes | null;
  track: TrackItem | null;
  buffer: AudioBuffer | null;
  bufferSource: AudioBufferSourceNode | null;
  isPlaying: boolean;
  startAudioTime: number;
  offsetSec: number;
  currentTime: number;
  duration: number;
  pitchPercent: number;
  tempBendPercent: number;
  loopBeats: 0 | 4 | 8 | 16;
  loopStartSec: number;
  stepIndex: number;
  nextStepTime: number;
  seed: number;
  waveformPeaks: number[];
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function generateProceduralWaveform(seed: number, energy: number, count = 160): number[] {
  const peaks: number[] = [];
  let s = seed || 1337;
  const baseAmp = 0.35 + (energy / 10) * 0.45;
  for (let i = 0; i < count; i++) {
    s = (s * 1664525 + 1013904223) % 4294967296;
    const rnd = s / 4294967296;
    const barPulse = i % 4 === 0 ? 1.0 : i % 2 === 0 ? 0.72 : 0.48;
    const phraseEnvelope = i < 14 || i > count - 12 ? 0.55 : i > 64 && i < 82 ? 0.42 : 1.0;
    peaks.push(Math.min(0.98, Math.max(0.14, baseAmp * barPulse * phraseEnvelope * (0.75 + rnd * 0.35))));
  }
  return peaks;
}

function extractWaveformFromBuffer(buffer: AudioBuffer, count = 160): number[] {
  const data = buffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(data.length / count));
  const peaks: number[] = [];
  for (let i = 0; i < count; i++) {
    const start = i * blockSize;
    let max = 0;
    const step = Math.max(1, Math.floor(blockSize / 64));
    for (let j = 0; j < blockSize && start + j < data.length; j += step) {
      const v = Math.abs(data[start + j]);
      if (v > max) max = v;
    }
    peaks.push(Math.max(0.08, Math.min(1, max)));
  }
  return peaks;
}

class DjAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private fxDelay: DelayNode | null = null;
  private fxFeedback: GainNode | null = null;
  private fxFilter: BiquadFilterNode | null = null;
  private fxWet: GainNode | null = null;
  private schedulerId: number | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private mixerState: MixerState | null = null;

  private decks: Record<DeckId, DeckAudioRuntime> = {
    A: this.createEmptyRuntime('A'),
    B: this.createEmptyRuntime('B'),
  };

  private createEmptyRuntime(id: DeckId): DeckAudioRuntime {
    return {
      id,
      nodes: null,
      track: null,
      buffer: null,
      bufferSource: null,
      isPlaying: false,
      startAudioTime: 0,
      offsetSec: 0,
      currentTime: 0,
      duration: 240,
      pitchPercent: 0,
      tempBendPercent: 0,
      loopBeats: 0,
      loopStartSec: 0,
      stepIndex: 0,
      nextStepTime: 0,
      seed: id === 'A' ? 101 : 202,
      waveformPeaks: generateProceduralWaveform(id === 'A' ? 101 : 202, 7),
    };
  }

  /**
   * Pre-warms and resumes the Web Audio API context on the first touch/click anywhere
   * in the booth so pressing PLAY on the orange SOLTAR mark fires with zero audio latency.
   */
  public warmUp(): void {
    this.ensureContext();
  }

  private getEffectivePitchPercent(deck: DeckAudioRuntime): number {
    return deck.pitchPercent + deck.tempBendPercent;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.82;

      this.masterAnalyser = this.ctx.createAnalyser();
      this.masterAnalyser.fftSize = 256;
      this.masterAnalyser.smoothingTimeConstant = 0.78;

      // Beat FX bus (Echo/Delay + Filter feedback)
      this.fxDelay = this.ctx.createDelay(2.0);
      this.fxDelay.delayTime.value = 0.375;
      this.fxFeedback = this.ctx.createGain();
      this.fxFeedback.gain.value = 0.42;
      this.fxFilter = this.ctx.createBiquadFilter();
      this.fxFilter.type = 'bandpass';
      this.fxFilter.frequency.value = 1400;
      this.fxFilter.Q.value = 0.8;
      this.fxWet = this.ctx.createGain();
      this.fxWet.gain.value = 0;

      this.fxDelay.connect(this.fxFilter);
      this.fxFilter.connect(this.fxFeedback);
      this.fxFeedback.connect(this.fxDelay);
      this.fxFilter.connect(this.fxWet);
      this.fxWet.connect(this.masterGain);

      this.masterGain.connect(this.masterAnalyser);
      this.masterAnalyser.connect(this.ctx.destination);

      this.decks.A.nodes = this.createChannelNodes(this.ctx);
      this.decks.B.nodes = this.createChannelNodes(this.ctx);

      // Noise buffer for hi-hats & claps
      const sampleRate = this.ctx.sampleRate;
      const noiseBuf = this.ctx.createBuffer(1, sampleRate * 0.5, sampleRate);
      const out = noiseBuf.getChannelData(0);
      for (let i = 0; i < out.length; i++) {
        out[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = noiseBuf;

      if (this.mixerState) {
        this.applyMixerState(this.mixerState);
      }

      this.startScheduler();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    return this.ctx;
  }

  private createChannelNodes(ctx: AudioContext): DeckChannelNodes {
    const input = ctx.createGain();
    const trim = ctx.createGain();
    const eqLow = ctx.createBiquadFilter();
    eqLow.type = 'lowshelf';
    eqLow.frequency.value = 250;

    const eqMid = ctx.createBiquadFilter();
    eqMid.type = 'peaking';
    eqMid.frequency.value = 1000;
    eqMid.Q.value = 1.1;

    const eqHigh = ctx.createBiquadFilter();
    eqHigh.type = 'highshelf';
    eqHigh.frequency.value = 4000;

    const filterLpf = ctx.createBiquadFilter();
    filterLpf.type = 'lowpass';
    filterLpf.frequency.value = 20000;
    filterLpf.Q.value = 2.8;

    const filterHpf = ctx.createBiquadFilter();
    filterHpf.type = 'highpass';
    filterHpf.frequency.value = 20;
    filterHpf.Q.value = 2.8;

    const fader = ctx.createGain();
    const xfade = ctx.createGain();
    const fxSend = ctx.createGain();
    fxSend.gain.value = 0;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.78;

    input.connect(trim);
    trim.connect(eqLow);
    eqLow.connect(eqMid);
    eqMid.connect(eqHigh);
    eqHigh.connect(filterLpf);
    filterLpf.connect(filterHpf);
    filterHpf.connect(fader);
    fader.connect(analyser);
    analyser.connect(xfade);
    xfade.connect(this.masterGain!);
    xfade.connect(fxSend);
    fxSend.connect(this.fxDelay!);

    return {
      input,
      trim,
      eqLow,
      eqMid,
      eqHigh,
      filterLpf,
      filterHpf,
      fader,
      xfade,
      fxSend,
      analyser,
    };
  }

  public async loadTrack(
    deckId: DeckId,
    track: TrackItem,
    audioBuffer?: AudioBuffer | null,
    startOffsetSec = 0
  ): Promise<{ duration: number; peaks: number[]; hasRealAudio: boolean }> {
    const deck = this.decks[deckId];
    this.stopBufferSource(deck);

    deck.track = track;
    deck.buffer = audioBuffer ?? null;
    deck.seed = hashSeed(`${track.id}-${track.artist}-${track.title}-${track.bpm}`);
    deck.offsetSec = Math.max(0, startOffsetSec);
    deck.currentTime = deck.offsetSec;
    deck.tempBendPercent = 0;
    deck.stepIndex = 0;
    deck.loopBeats = 0;

    if (audioBuffer) {
      deck.duration = audioBuffer.duration;
      deck.waveformPeaks = extractWaveformFromBuffer(audioBuffer);
    } else {
      deck.duration = 240;
      deck.waveformPeaks = generateProceduralWaveform(deck.seed, track.energy);
    }

    if (deck.isPlaying) {
      this.startDeckPlayback(deckId);
    }

    return {
      duration: deck.duration,
      peaks: deck.waveformPeaks,
      hasRealAudio: Boolean(audioBuffer),
    };
  }

  public async decodeAudioFile(file: File): Promise<AudioBuffer> {
    const ctx = this.ensureContext();
    if (!ctx) {
      throw new Error('El navegador no soporta Web Audio API.');
    }
    const arrayBuffer = await file.arrayBuffer();
    return ctx.decodeAudioData(arrayBuffer);
  }

  public setPlaying(deckId: DeckId, shouldPlay: boolean): void {
    const ctx = this.ensureContext();
    const deck = this.decks[deckId];
    if (!deck.track) return;

    if (shouldPlay && !deck.isPlaying) {
      deck.isPlaying = true;
      if (ctx) {
        deck.startAudioTime = ctx.currentTime;
      }
      this.startDeckPlayback(deckId);
    } else if (!shouldPlay && deck.isPlaying) {
      deck.currentTime = this.getDeckTime(deckId);
      deck.offsetSec = deck.currentTime;
      deck.isPlaying = false;
      deck.tempBendPercent = 0;
      this.stopBufferSource(deck);
    }
  }

  private startDeckPlayback(deckId: DeckId): void {
    const ctx = this.ensureContext();
    const deck = this.decks[deckId];
    if (!ctx || !deck.nodes) return;

    this.stopBufferSource(deck);

    const effectivePitch = this.getEffectivePitchPercent(deck);

    if (deck.buffer) {
      const source = ctx.createBufferSource();
      source.buffer = deck.buffer;
      source.playbackRate.value = Math.max(0.5, 1 + effectivePitch / 100);
      source.loop = true;
      source.connect(deck.nodes.input);
      const startPos = deck.offsetSec % Math.max(1, deck.buffer.duration);
      source.start(ctx.currentTime, startPos);
      deck.bufferSource = source;
      deck.startAudioTime = ctx.currentTime;
    } else if (deck.track) {
      // Zero-latency instant downbeat trigger: fire the first step immediately (< 5ms)
      // instead of waiting for the next scheduler interval!
      const effectiveBpm = calculateEffectiveBpm(deck.track.bpm, effectivePitch) || 128;
      const stepDur = 60 / effectiveBpm / 4;
      const startStep =
        deck.offsetSec < 0.25 ? 0 : Math.floor(deck.offsetSec / stepDur) % 16;
      const fireAt = ctx.currentTime + 0.004;
      deck.startAudioTime = fireAt;
      deck.stepIndex = startStep;
      this.scheduleSynthStep(deck, deck.stepIndex, fireAt, stepDur);
      deck.stepIndex = (deck.stepIndex + 1) % 16;
      deck.nextStepTime = fireAt + stepDur;
    }
  }

  private stopBufferSource(deck: DeckAudioRuntime): void {
    if (deck.bufferSource) {
      try {
        deck.bufferSource.stop();
        deck.bufferSource.disconnect();
      } catch {
        // already stopped
      }
      deck.bufferSource = null;
    }
  }

  public setPitch(deckId: DeckId, pitchPercent: number): void {
    const deck = this.decks[deckId];
    if (deck.isPlaying) {
      deck.offsetSec = this.getDeckTime(deckId);
      if (this.ctx) {
        deck.startAudioTime = this.ctx.currentTime;
      }
    }
    deck.pitchPercent = pitchPercent;
    if (deck.bufferSource && this.ctx) {
      const eff = this.getEffectivePitchPercent(deck);
      deck.bufferSource.playbackRate.setTargetAtTime(
        Math.max(0.5, 1 + eff / 100),
        this.ctx.currentTime,
        0.015
      );
    }
  }

  /**
   * Smooth live DJ pitch-bend while holding '-' (brake) or '+' (push forward).
   * Releases cleanly back to the exact fader pitch when the button is lifted.
   */
  public setTempBend(deckId: DeckId, bendPercent: number): void {
    const deck = this.decks[deckId];
    if (deck.tempBendPercent === bendPercent) return;
    if (deck.isPlaying) {
      deck.offsetSec = this.getDeckTime(deckId);
      if (this.ctx) {
        deck.startAudioTime = this.ctx.currentTime;
      }
    }
    deck.tempBendPercent = bendPercent;
    if (deck.bufferSource && this.ctx) {
      const eff = this.getEffectivePitchPercent(deck);
      deck.bufferSource.playbackRate.setTargetAtTime(
        Math.max(0.5, 1 + eff / 100),
        this.ctx.currentTime,
        0.012
      );
    }
  }

  public seek(deckId: DeckId, targetSec: number): void {
    const deck = this.decks[deckId];
    const safeSec = Math.max(0, Math.min(deck.duration, targetSec));
    deck.offsetSec = safeSec;
    deck.currentTime = safeSec;
    if (deck.isPlaying) {
      this.startDeckPlayback(deckId);
    }
  }

  /**
   * Tactile single-tap beat nudge:
   * - Positive deltaSec ('+'): pulls the track/beat slightly FORWARD (adelantar un golpe).
   * - Negative deltaSec ('-'): holds the track/beat slightly BACK (frenar un golpe).
   */
  public nudge(deckId: DeckId, deltaSec: number): void {
    const deck = this.decks[deckId];
    const nowTime = this.getDeckTime(deckId);
    const nextSec = Math.max(0, Math.min(deck.duration, nowTime + deltaSec));

    if (deck.buffer || !deck.isPlaying || !this.ctx) {
      this.seek(deckId, nextSec);
      return;
    }

    // For active synth decks, shift BOTH the timeline position AND the exact upcoming beat phase
    // without cutting off sound or resetting the bar!
    deck.offsetSec = nextSec;
    deck.currentTime = nextSec;
    deck.startAudioTime = this.ctx.currentTime;
    deck.nextStepTime = Math.max(this.ctx.currentTime + 0.004, deck.nextStepTime - deltaSec);
  }

  public setLoop(deckId: DeckId, beats: 0 | 4 | 8 | 16): void {
    const deck = this.decks[deckId];
    deck.loopBeats = beats;
    deck.loopStartSec = this.getDeckTime(deckId);
    if (deck.bufferSource && deck.buffer && deck.track) {
      if (beats > 0) {
        const bpm = calculateEffectiveBpm(deck.track.bpm, deck.pitchPercent) || 128;
        const loopLen = (60 / bpm) * beats;
        deck.bufferSource.loop = true;
        deck.bufferSource.loopStart = deck.loopStartSec % deck.buffer.duration;
        deck.bufferSource.loopEnd = Math.min(
          deck.buffer.duration,
          deck.bufferSource.loopStart + loopLen
        );
      } else {
        deck.bufferSource.loopStart = 0;
        deck.bufferSource.loopEnd = deck.buffer.duration;
      }
    }
  }

  public syncPhaseTo(slaveId: DeckId, masterId: DeckId): void {
    const slave = this.decks[slaveId];
    const master = this.decks[masterId];
    if (!slave.isPlaying || !master.isPlaying) return;
    slave.stepIndex = master.stepIndex % 16;
    slave.nextStepTime = master.nextStepTime;
  }

  public applyMixerState(state: MixerState): void {
    this.mixerState = state;
    if (!this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(state.masterVolume, now, 0.015);

    const { gainA, gainB } = computeCrossfaderGains(state.crossfader, state.crossfaderCurve);

    this.applyChannel('A', state.chA, gainA, state, now);
    this.applyChannel('B', state.chB, gainB, state, now);

    // Master Beat FX settings
    if (this.fxDelay && this.fxFeedback && this.fxFilter && this.fxWet) {
      const masterTrack = this.decks.A.track || this.decks.B.track;
      const baseBpm = masterTrack
        ? calculateEffectiveBpm(masterTrack.bpm, this.decks.A.track ? this.decks.A.pitchPercent : this.decks.B.pitchPercent)
        : 128;
      const beatSec = 60 / Math.max(70, baseBpm);
      const delaySec = this.computeFxDelay(state.fxType, beatSec, state.fxBeats);

      this.fxDelay.delayTime.setTargetAtTime(delaySec, now, 0.04);
      this.fxFeedback.gain.setTargetAtTime(
        state.fxType === 'reverb' ? 0.65 : state.fxType === 'flanger' ? 0.72 : 0.45,
        now,
        0.04
      );
      this.fxFilter.type = state.fxType === 'filter' ? 'bandpass' : 'highpass';
      this.fxFilter.frequency.setTargetAtTime(
        state.fxType === 'filter' ? 350 + state.fxDepth * 3200 : state.fxType === 'reverb' ? 600 : 320,
        now,
        0.04
      );
      this.fxWet.gain.setTargetAtTime(state.fxEnabled ? state.fxDepth * 0.72 : 0, now, 0.03);
    }
  }

  private computeFxDelay(type: BeatFxType, beatSec: number, beats: 0.5 | 1 | 2): number {
    if (type === 'flanger') return 0.014;
    if (type === 'reverb') return 0.068;
    return Math.min(1.8, Math.max(0.05, beatSec * beats * 0.75));
  }

  private applyChannel(
    id: DeckId,
    ch: MixerState['chA'],
    xfadeGain: number,
    mixer: MixerState,
    now: number
  ): void {
    const nodes = this.decks[id].nodes;
    if (!nodes) return;

    const trimLinear = Math.pow(10, ch.trim / 20);
    nodes.trim.gain.setTargetAtTime(trimLinear, now, 0.015);

    const eqToDb = (v: number) => (v <= -0.95 ? -34 : v >= 0 ? v * 10 : v * 26);
    nodes.eqLow.gain.setTargetAtTime(eqToDb(ch.eqLow), now, 0.02);
    nodes.eqMid.gain.setTargetAtTime(eqToDb(ch.eqMid), now, 0.02);
    nodes.eqHigh.gain.setTargetAtTime(eqToDb(ch.eqHigh), now, 0.02);

    // Sound Color Dual Filter (-1 = LPF down to 160Hz, 0 = flat, +1 = HPF up to 5200Hz)
    if (ch.filter < -0.04) {
      const amt = Math.abs(ch.filter);
      const cutoff = 20000 * Math.pow(160 / 20000, amt);
      nodes.filterLpf.frequency.setTargetAtTime(cutoff, now, 0.02);
      nodes.filterHpf.frequency.setTargetAtTime(20, now, 0.02);
    } else if (ch.filter > 0.04) {
      const amt = ch.filter;
      const cutoff = 20 * Math.pow(5200 / 20, amt);
      nodes.filterHpf.frequency.setTargetAtTime(cutoff, now, 0.02);
      nodes.filterLpf.frequency.setTargetAtTime(20000, now, 0.02);
    } else {
      nodes.filterLpf.frequency.setTargetAtTime(20000, now, 0.02);
      nodes.filterHpf.frequency.setTargetAtTime(20, now, 0.02);
    }

    nodes.fader.gain.setTargetAtTime(ch.volume, now, 0.015);
    nodes.xfade.gain.setTargetAtTime(xfadeGain, now, 0.015);

    const fxSendLevel =
      mixer.fxEnabled && (mixer.fxTarget === 'MASTER' || mixer.fxTarget === id)
        ? mixer.fxDepth
        : 0;
    nodes.fxSend.gain.setTargetAtTime(fxSendLevel, now, 0.02);
  }

  public getDeckTime(deckId: DeckId): number {
    const deck = this.decks[deckId];
    if (!deck.isPlaying || !this.ctx) {
      return deck.currentTime;
    }
    const rate = Math.max(0.5, 1 + this.getEffectivePitchPercent(deck) / 100);
    const elapsed = Math.max(0, (this.ctx.currentTime - deck.startAudioTime) * rate);
    let t = deck.offsetSec + elapsed;

    if (deck.loopBeats > 0 && deck.track) {
      const bpm = calculateEffectiveBpm(deck.track.bpm, this.getEffectivePitchPercent(deck)) || 128;
      const loopLen = (60 / bpm) * deck.loopBeats;
      if (t >= deck.loopStartSec + loopLen) {
        t = deck.loopStartSec + ((t - deck.loopStartSec) % loopLen);
      }
    }

    return deck.duration > 0 ? t % deck.duration : t;
  }

  public getWaveformPeaks(deckId: DeckId): number[] {
    return this.decks[deckId].waveformPeaks;
  }

  public getMeterLevels(): { A: number; B: number; master: number } {
    return {
      A: this.readAnalyserLevel(this.decks.A.nodes?.analyser ?? null, this.decks.A.isPlaying),
      B: this.readAnalyserLevel(this.decks.B.nodes?.analyser ?? null, this.decks.B.isPlaying),
      master: this.readAnalyserLevel(
        this.masterAnalyser,
        this.decks.A.isPlaying || this.decks.B.isPlaying
      ),
    };
  }

  private readAnalyserLevel(analyser: AnalyserNode | null, active: boolean): number {
    if (!analyser || !active) return 0;
    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteTimeDomainData(data);
    let sumSq = 0;
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / data.length);
    return Math.min(1, rms * 2.6);
  }

  private startScheduler(): void {
    if (this.schedulerId !== null) return;
    this.schedulerId = window.setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const lookahead = 0.065;
      (['A', 'B'] as DeckId[]).forEach((id) => {
        const deck = this.decks[id];
        if (!deck.isPlaying || !deck.track || deck.buffer || !deck.nodes) return;

        const effectiveBpm =
          calculateEffectiveBpm(deck.track.bpm, this.getEffectivePitchPercent(deck)) || 128;
        const stepDur = 60 / effectiveBpm / 4; // 16th-note resolution

        if (deck.nextStepTime < this.ctx!.currentTime - 0.12) {
          deck.nextStepTime = this.ctx!.currentTime + 0.008;
        }

        while (deck.nextStepTime < this.ctx!.currentTime + lookahead) {
          this.scheduleSynthStep(deck, deck.stepIndex, deck.nextStepTime, stepDur);
          deck.nextStepTime += stepDur;
          deck.stepIndex = (deck.stepIndex + 1) % 16;
        }
      });
    }, 12);
  }

  private scheduleSynthStep(
    deck: DeckAudioRuntime,
    step: number,
    time: number,
    stepDur: number
  ): void {
    if (!this.ctx || !deck.nodes || !deck.track) return;
    const dest = deck.nodes.input;
    const seed = deck.seed;
    const grooveStyle = seed % 6; // 6 distinct club characters so every track sounds unique
    const semitoneRootOffset = ((seed >> 3) % 7) - 3; // Transpose root subtly per track seed
    const baseCamelotFreq = camelotToRootFreq(deck.track.camelotKey);
    const rootFreq = baseCamelotFreq * Math.pow(2, semitoneRootOffset / 12);
    const energy = deck.track.energy;
    const genreLower = deck.track.genre.toLowerCase();
    const isAcid = grooveStyle === 1 || genreLower.includes('acid') || genreLower.includes('electro');
    const isBreak = grooveStyle === 4 || genreLower.includes('break') || genreLower.includes('garage');
    const isIndie = grooveStyle === 3 || genreLower.includes('indie') || genreLower.includes('rock') || genreLower.includes('disco');
    const isHouse = grooveStyle === 2 || genreLower.includes('house') || genreLower.includes('deep');
    const isMelodic = grooveStyle === 5 || genreLower.includes('melodic') || genreLower.includes('trance');
    const patternVariant = (seed >> 5) % 4;

    // 1. Kick Drum (character tailored to groove style)
    const kickHit = isBreak
      ? step === 0 || step === 6 || step === 10 || (patternVariant === 3 && step === 14)
      : isIndie && patternVariant === 1
        ? step === 0 || step === 4 || step === 8 || step === 10 || step === 12
        : step % 4 === 0;
    if (kickHit) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const kickStartHz = isHouse ? 128 : isAcid ? 165 : isIndie ? 115 : 148;
      const kickEndHz = isHouse ? 48 : isIndie ? 52 : 40;
      osc.frequency.setValueAtTime(kickStartHz, time);
      osc.frequency.exponentialRampToValueAtTime(kickEndHz, time + (isIndie ? 0.07 : 0.095));
      gain.gain.setValueAtTime(0.56, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + (isHouse ? 0.22 : 0.28));
      osc.connect(gain);
      gain.connect(dest);
      osc.start(time);
      osc.stop(time + 0.3);
    }

    // 2. Hi-Hat / Shaker pattern
    const hatPattern =
      grooveStyle === 0
        ? step % 4 === 2 || (energy >= 7 && step % 2 === 1)
        : grooveStyle === 2
          ? step % 4 === 2 || step === 7 || step === 15
          : grooveStyle === 3
            ? step % 2 === 0
            : grooveStyle === 4
              ? step % 2 === 1 || step === 14
              : step % 4 === 2 || step === 3 || step === 11;
    if (this.noiseBuffer && hatPattern) {
      const isOpen = step % 4 === 2;
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = isOpen ? (isIndie ? 5600 : 7000) : 9600;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(isOpen ? 0.13 : 0.055, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + (isOpen ? 0.11 : 0.032));
      noise.connect(hp);
      hp.connect(gain);
      gain.connect(dest);
      noise.start(time);
      noise.stop(time + 0.14);
    }

    // 3. Snare / Clap / Rimshot
    const clapHit = isBreak ? step === 4 || step === 12 || step === 15 : step === 4 || step === 12;
    if (this.noiseBuffer && clapHit) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = isIndie ? 1950 : isHouse ? 1300 : 1550;
      bp.Q.value = isIndie ? 1.1 : 1.8;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(step === 15 ? 0.08 : 0.14, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + (isIndie ? 0.16 : 0.12));
      noise.connect(bp);
      bp.connect(gain);
      gain.connect(dest);
      noise.start(time);
      noise.stop(time + 0.18);
    }

    // 4. Signature Bassline (6 distinct rhythmic & harmonic basslines)
    const bassPatterns: number[][] = [
      [2, 6, 10, 14], // Driving off-beat techno
      [0, 3, 6, 9, 11, 14], // Acid 303 rolling
      [0, 3, 6, 10, 13], // Deep House organ bounce
      [0, 2, 4, 7, 8, 10, 12, 14], // Indie / Disco 8th-note bass
      [0, 3, 8, 11, 14], // UK Garage / Breakbeat sub
      [0, 2, 3, 6, 8, 10, 11, 14], // Progressive rolling 16ths
    ];
    const activeBassSteps = bassPatterns[grooveStyle];
    if (activeBassSteps.includes(step)) {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = isAcid ? 'sawtooth' : isHouse ? 'sine' : isIndie ? 'square' : 'triangle';

      const minorThird = deck.track.camelotKey.endsWith('A') ? 3 : 4;
      const noteMap =
        patternVariant === 0
          ? [0, 0, minorThird, 7]
          : patternVariant === 1
            ? [0, 5, 7, 10]
            : patternVariant === 2
              ? [0, minorThird, 5, 7]
              : [0, 7, 5, minorThird];
      const semitoneShift = noteMap[Math.floor(step / 4) % noteMap.length];
      const freq = rootFreq * Math.pow(2, semitoneShift / 12);
      osc.frequency.setValueAtTime(freq, time);

      filter.type = 'lowpass';
      filter.Q.value = isAcid ? 10 : isIndie ? 3.5 : 2.2;
      filter.frequency.setValueAtTime(isAcid ? 1250 : isIndie ? 780 : isHouse ? 280 : 420, time);
      filter.frequency.exponentialRampToValueAtTime(135, time + stepDur * 1.4);

      gain.gain.setValueAtTime(isHouse ? 0.3 : 0.22, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + stepDur * 1.5);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      osc.start(time);
      osc.stop(time + stepDur * 1.65);
    }

    // 5. Melodic Hook / Chord Stab (unique timbre & rhythm per track)
    const hookPatterns: number[][] = [
      [3, 11], // Dub Techno stabs
      [0, 6, 12], // Acid counter-pluck
      [0, 3, 6, 10], // Classic House piano/organ chords
      [0, 4, 6, 10, 14], // Indie/Nu-Disco bright synth riff
      [2, 10, 13], // UK Garage chord hits
      [0, 2, 4, 7, 8, 10, 12, 15], // Melodic Techno arpeggio
    ];
    const activeHookSteps = hookPatterns[grooveStyle];
    if (activeHookSteps.includes(step)) {
      const minorThird = deck.track.camelotKey.endsWith('A') ? 3 : 4;
      const chordIntervals = isMelodic || isIndie
        ? [0, minorThird, 7, 12][(step + patternVariant) % 4]
        : null;

      if (chordIntervals !== null) {
        // Single-note melodic riff / arpeggio
        const osc = this.ctx.createOscillator();
        const lp = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        osc.type = isIndie ? 'triangle' : 'sawtooth';
        osc.frequency.setValueAtTime(rootFreq * 4 * Math.pow(2, chordIntervals / 12), time);
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(isIndie ? 2600 : 2100, time);
        lp.frequency.exponentialRampToValueAtTime(380, time + 0.19);
        gain.gain.setValueAtTime(0.075, time);
        gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.21);
        osc.connect(lp);
        lp.connect(gain);
        gain.connect(dest);
        osc.start(time);
        osc.stop(time + 0.23);
      } else {
        // 3-note chord stab
        const intervals = [0, minorThird, 7];
        intervals.forEach((semi) => {
          const osc = this.ctx!.createOscillator();
          const lp = this.ctx!.createBiquadFilter();
          const gain = this.ctx!.createGain();
          osc.type = isHouse ? 'triangle' : 'sawtooth';
          osc.frequency.setValueAtTime(rootFreq * 4 * Math.pow(2, semi / 12), time);
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(isHouse ? 1900 : 1450, time);
          lp.frequency.exponentialRampToValueAtTime(280, time + 0.22);
          gain.gain.setValueAtTime(0.048, time);
          gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.25);
          osc.connect(lp);
          lp.connect(gain);
          gain.connect(dest);
          osc.start(time);
          osc.stop(time + 0.27);
        });
      }
    }
  }
}

export const djAudioEngine = new DjAudioEngine();
