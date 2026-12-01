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
      loopBeats: 0,
      loopStartSec: 0,
      stepIndex: 0,
      nextStepTime: 0,
      seed: id === 'A' ? 101 : 202,
      waveformPeaks: generateProceduralWaveform(id === 'A' ? 101 : 202, 7),
    };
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
    deck.seed = hashSeed(`${track.artist}-${track.title}-${track.bpm}`);
    deck.offsetSec = Math.max(0, startOffsetSec);
    deck.currentTime = deck.offsetSec;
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
        deck.nextStepTime = ctx.currentTime + 0.03;
      }
      this.startDeckPlayback(deckId);
    } else if (!shouldPlay && deck.isPlaying) {
      deck.currentTime = this.getDeckTime(deckId);
      deck.offsetSec = deck.currentTime;
      deck.isPlaying = false;
      this.stopBufferSource(deck);
    }
  }

  private startDeckPlayback(deckId: DeckId): void {
    const ctx = this.ensureContext();
    const deck = this.decks[deckId];
    if (!ctx || !deck.nodes) return;

    this.stopBufferSource(deck);

    if (deck.buffer) {
      const source = ctx.createBufferSource();
      source.buffer = deck.buffer;
      source.playbackRate.value = Math.max(0.5, 1 + deck.pitchPercent / 100);
      source.loop = true;
      source.connect(deck.nodes.input);
      const startPos = deck.offsetSec % Math.max(1, deck.buffer.duration);
      source.start(0, startPos);
      deck.bufferSource = source;
      deck.startAudioTime = ctx.currentTime;
    } else {
      deck.startAudioTime = ctx.currentTime;
      deck.nextStepTime = ctx.currentTime + 0.02;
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
      deck.bufferSource.playbackRate.setTargetAtTime(
        Math.max(0.5, 1 + pitchPercent / 100),
        this.ctx.currentTime,
        0.02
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

  public nudge(deckId: DeckId, deltaSec: number): void {
    const nowTime = this.getDeckTime(deckId);
    this.seek(deckId, nowTime + deltaSec);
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
    const rate = Math.max(0.5, 1 + deck.pitchPercent / 100);
    const elapsed = (this.ctx.currentTime - deck.startAudioTime) * rate;
    let t = deck.offsetSec + elapsed;

    if (deck.loopBeats > 0 && deck.track) {
      const bpm = calculateEffectiveBpm(deck.track.bpm, deck.pitchPercent) || 128;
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
      const lookahead = 0.11;
      (['A', 'B'] as DeckId[]).forEach((id) => {
        const deck = this.decks[id];
        if (!deck.isPlaying || !deck.track || deck.buffer || !deck.nodes) return;

        const effectiveBpm = calculateEffectiveBpm(deck.track.bpm, deck.pitchPercent) || 128;
        const stepDur = 60 / effectiveBpm / 4; // 16th-note resolution

        if (deck.nextStepTime < this.ctx!.currentTime - 0.15) {
          deck.nextStepTime = this.ctx!.currentTime + 0.02;
        }

        while (deck.nextStepTime < this.ctx!.currentTime + lookahead) {
          this.scheduleSynthStep(deck, deck.stepIndex, deck.nextStepTime, stepDur);
          deck.nextStepTime += stepDur;
          deck.stepIndex = (deck.stepIndex + 1) % 16;
        }
      });
    }, 25);
  }

  private scheduleSynthStep(
    deck: DeckAudioRuntime,
    step: number,
    time: number,
    stepDur: number
  ): void {
    if (!this.ctx || !deck.nodes || !deck.track) return;
    const dest = deck.nodes.input;
    const rootFreq = camelotToRootFreq(deck.track.camelotKey);
    const energy = deck.track.energy;
    const genreLower = deck.track.genre.toLowerCase();
    const isAcid = genreLower.includes('acid') || genreLower.includes('electro');
    const isMinimal = genreLower.includes('minimal') || genreLower.includes('deep');
    const patternVariant = deck.seed % 4;

    // 1. Club Kick on 4-on-the-floor (or electro syncopation)
    const kickHit = isAcid && patternVariant === 0
      ? step === 0 || step === 6 || step === 10
      : step % 4 === 0;
    if (kickHit) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isMinimal ? 118 : 145, time);
      osc.frequency.exponentialRampToValueAtTime(42, time + 0.09);
      gain.gain.setValueAtTime(0.55, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + (isMinimal ? 0.2 : 0.28));
      osc.connect(gain);
      gain.connect(dest);
      osc.start(time);
      osc.stop(time + 0.3);
    }

    // 2. Offbeat Open / Closed Hi-Hat
    if (this.noiseBuffer && (step % 4 === 2 || (energy >= 8 && step % 2 === 1))) {
      const isOpen = step % 4 === 2;
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = isOpen ? 6800 : 9500;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(isOpen ? 0.14 : 0.06, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + (isOpen ? 0.11 : 0.035));
      noise.connect(hp);
      hp.connect(gain);
      gain.connect(dest);
      noise.start(time);
      noise.stop(time + 0.14);
    }

    // 3. Club Clap on beats 2 & 4
    if (this.noiseBuffer && (step === 4 || step === 12)) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1450;
      bp.Q.value = 1.6;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.13, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.12);
      noise.connect(bp);
      bp.connect(gain);
      gain.connect(dest);
      noise.start(time);
      noise.stop(time + 0.14);
    }

    // 4. Rolling Sub / Acid Bassline in exact Camelot root key
    const bassSteps =
      patternVariant === 0
        ? [2, 6, 10, 14]
        : patternVariant === 1
          ? [0, 3, 6, 11, 14]
          : patternVariant === 2
            ? [2, 5, 8, 11, 14]
            : [1, 2, 6, 9, 14];
    if (bassSteps.includes(step)) {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = isAcid ? 'sawtooth' : 'triangle';
      const semitoneShift = step === 14 ? 3 : step === 10 ? 7 : 0;
      const freq = rootFreq * Math.pow(2, semitoneShift / 12);
      osc.frequency.setValueAtTime(freq, time);

      filter.type = 'lowpass';
      filter.Q.value = isAcid ? 8.5 : 2.2;
      filter.frequency.setValueAtTime(isAcid ? 950 : 340, time);
      filter.frequency.exponentialRampToValueAtTime(140, time + stepDur * 1.4);

      gain.gain.setValueAtTime(0.24, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + stepDur * 1.5);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      osc.start(time);
      osc.stop(time + stepDur * 1.6);
    }

    // 5. Dub Techno / Deep House Chord Stab
    const stabStep = patternVariant % 2 === 0 ? 3 : 10;
    if (step === stabStep) {
      const minorThird = deck.track.camelotKey.endsWith('A') ? 3 : 4;
      const intervals = [0, minorThird, 7];
      intervals.forEach((semi) => {
        const osc = this.ctx!.createOscillator();
        const lp = this.ctx!.createBiquadFilter();
        const gain = this.ctx!.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(rootFreq * 4 * Math.pow(2, semi / 12), time);
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1600, time);
        lp.frequency.exponentialRampToValueAtTime(280, time + 0.24);
        gain.gain.setValueAtTime(0.045, time);
        gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.26);
        osc.connect(lp);
        lp.connect(gain);
        gain.connect(dest);
        osc.start(time);
        osc.stop(time + 0.28);
      });
    }
  }
}

export const djAudioEngine = new DjAudioEngine();
