export interface AudioChunkPlan {
  index: number;
  startSec: number;
  endSec: number;
}

export interface ByteSliceChunkPlan {
  index: number;
  startByte: number;
  endByte: number;
  startSec: number;
  endSec: number;
}

export interface ChunkTrackCandidate {
  timestampSec: number;
  timestamp: string;
  artist: string;
  title: string;
  remix?: string;
  label?: string;
  year?: string;
  bpm: number;
  camelotKey: string;
  musicalKey?: string;
  genre: string;
  energy: number;
  confidence: number;
  heardLyrics?: string;
  sonicClues?: string;
  transitionNote?: string;
  fingerprintProvider?: 'acrcloud' | 'audd';
  directSpotifyUrl?: string;
  directYoutubeUrl?: string;
  directAppleMusicUrl?: string;
}

export interface ExtractedAudioChunk {
  index: number;
  startSec: number;
  endSec: number;
  blob: Blob;
  mimeType: string;
  fileName: string;
  detectedBpm: number | null;
}

export interface WavHeaderInfo {
  audioFormat: number;
  numChannels: number;
  sampleRate: number;
  bitsPerSample: number;
  byteRate: number;
  blockAlign: number;
  dataOffset: number;
  dataSize: number;
  durationSec: number;
}

const TARGET_ANALYSIS_SAMPLE_RATE = 16000;
// Strictly <= 480 KB (~14s of 16kHz mono WAV = 448 KB, or ~15-20s of 192-256 kbps MP3):
// ACRCloud/AudD gold-standard 16kHz PCM rate AND strictly under 1 MB reverse-proxy limits
// so 130 MB - 2 GB sessions never hit "Failed to fetch".
export const MAX_VERCEL_SAFE_CHUNK_BYTES = 480 * 1024;

/**
 * Normalizes browser-reported audio MIME types into Gemini-accepted canonical audio types.
 */
export function normalizeAudioMimeType(mimeType: string | undefined, fileName: string): string {
  const lower = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (lower === 'audio/mp3' || lower === 'audio/mpeg' || lower === 'audio/x-mpeg') {
    return 'audio/mpeg';
  }
  if (lower === 'audio/wav' || lower === 'audio/x-wav' || lower === 'audio/wave') {
    return 'audio/wav';
  }
  if (lower === 'audio/mp4' || lower === 'audio/x-m4a' || lower === 'audio/m4a') {
    return 'audio/mp4';
  }
  if (lower === 'audio/aac' || lower === 'audio/x-aac') {
    return 'audio/aac';
  }
  if (lower === 'audio/ogg' || lower === 'application/ogg') {
    return 'audio/ogg';
  }
  if (lower === 'audio/flac' || lower === 'audio/x-flac') {
    return 'audio/flac';
  }
  if (lower === 'audio/webm') {
    return 'audio/webm';
  }

  const extMatch = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch?.[1];
  switch (ext) {
    case 'wav':
      return 'audio/wav';
    case 'm4a':
    case 'mp4':
      return 'audio/mp4';
    case 'aac':
      return 'audio/aac';
    case 'ogg':
    case 'oga':
      return 'audio/ogg';
    case 'flac':
      return 'audio/flac';
    case 'webm':
      return 'audio/webm';
    default:
      return 'audio/mpeg';
  }
}

const MPEG1_L3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const MPEG2_L3_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const MPEG1_SAMPLE_RATES = [44100, 48000, 32000, 0];
const MPEG2_SAMPLE_RATES = [22050, 24000, 16000, 0];

function parseMp3FrameLength(bytes: Uint8Array, pos: number): number | null {
  if (pos + 4 > bytes.byteLength) return null;
  if (bytes[pos] !== 0xff || (bytes[pos + 1] & 0xe0) !== 0xe0) return null;
  const versionBits = (bytes[pos + 1] >> 3) & 0x03; // 3 = MPEG1, 2 = MPEG2
  const layerBits = (bytes[pos + 1] >> 1) & 0x03; // 1 = Layer III
  const bitrateIdx = (bytes[pos + 2] >> 4) & 0x0f;
  const sampleRateIdx = (bytes[pos + 2] >> 2) & 0x03;
  const padding = (bytes[pos + 2] >> 1) & 0x01;

  if (versionBits === 0x01 || layerBits === 0x00 || bitrateIdx === 0x00 || bitrateIdx === 0x0f || sampleRateIdx === 0x03) {
    return null;
  }

  // Exact Layer III frame size validation (prevents landing on false 0xFF 0xE0 payload bytes!)
  if (layerBits === 0x01) {
    const isMpeg1 = versionBits === 0x03;
    const kbps = isMpeg1 ? MPEG1_L3_BITRATES[bitrateIdx] : MPEG2_L3_BITRATES[bitrateIdx];
    const sr = isMpeg1 ? MPEG1_SAMPLE_RATES[sampleRateIdx] : MPEG2_SAMPLE_RATES[sampleRateIdx];
    if (!kbps || !sr) return null;
    const coeff = isMpeg1 ? 144000 : 72000;
    const frameLen = Math.floor((coeff * kbps) / sr) + padding;
    return frameLen >= 24 && frameLen <= 2880 ? frameLen : null;
  }

  return 0; // Non-L3 valid MPEG header
}

/**
 * Finds the first verified MPEG Layer-3/2/1 frame sync header in a sliced MP3 buffer
 * by confirming TWO consecutive valid MPEG frames whenever buffer length permits.
 * This ensures raw byte-sliced chunks from huge (130 MB - 2 GB) MP3 sets decode cleanly in ACRCloud/AudD.
 */
export function alignMp3FrameOffset(bytes: Uint8Array): number {
  const limit = Math.min(bytes.byteLength - 4, 24 * 1024);
  let firstSingleMatch = -1;

  for (let i = 0; i < limit; i++) {
    const frameLen = parseMp3FrameLength(bytes, i);
    if (frameLen === null) continue;
    if (firstSingleMatch === -1) firstSingleMatch = i;

    if (frameLen > 0 && i + frameLen + 4 <= bytes.byteLength) {
      const nextLen = parseMp3FrameLength(bytes, i + frameLen);
      if (nextLen !== null) {
        return i; // Confirmed 2 consecutive real MPEG frames!
      }
    }
  }

  return firstSingleMatch >= 0 ? firstSingleMatch : 0;
}

/**
 * Encodes a Blob into raw base64 string (without data-URL prefix) for JSON fallback uploads.
 */
export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

/**
 * Plans time windows across an audio session of ANY length.
 * - Short clips (<= 25s): 1 full window (<= 600 KB at 12kHz mono WAV).
 * - Medium sets (<= 15 min): contiguous 20s windows with 4s overlap (~480 KB each).
 * - Long DJ sets (15 min to multi-hour): evenly spaced 20s windows every ~2 minutes
 *   (up to maxChunks, default 36) so almost every track in a 1h-2h DJ set is sampled
 *   while keeping every uploaded WAV chunk ~480 KB (fast, proxy-safe & ideal for fingerprinting).
 */
export function planAudioChunks(
  durationSec: number,
  options?: {
    windowSec?: number;
    overlapSec?: number;
    maxChunks?: number;
  }
): AudioChunkPlan[] {
  const safeDuration = Math.max(1, Math.round(durationSec));
  const maxChunks = Math.max(1, options?.maxChunks ?? 36);

  if (safeDuration <= 25) {
    return [{ index: 0, startSec: 0, endSec: safeDuration }];
  }

  // Up to 15 minutes: contiguous overlapping 14s windows (~448 KB each at 16kHz mono WAV, ACRCloud optimal!)
  // Only use contiguous mode if it fits within maxChunks; otherwise distribute evenly to reach safeDuration
  const windowSec = Math.min(options?.windowSec ?? 14, 15);
  const overlapSec = Math.min(options?.overlapSec ?? 2, Math.floor(windowSec / 3));
  const step = Math.max(8, windowSec - overlapSec);
  const neededContiguous = Math.ceil(Math.max(1, safeDuration - windowSec) / step) + 1;

  if (safeDuration <= 15 * 60 && neededContiguous <= maxChunks) {
    const plans: AudioChunkPlan[] = [];
    let start = 0;

    while (start < safeDuration && plans.length < maxChunks) {
      const end = Math.min(safeDuration, start + windowSec);
      plans.push({ index: plans.length, startSec: start, endSec: end });
      if (end >= safeDuration) break;
      start += step;
    }
    return plans;
  }

  // Medium/Long DJ sets: distribute 14s windows (~448 KB each at 16kHz mono WAV) evenly across the full timeline up to safeDuration
  const targetCount = Math.min(
    maxChunks,
    Math.max(16, Math.ceil(safeDuration / (safeDuration <= 15 * 60 ? 25 : 120)))
  );
  const usableSpan = Math.max(1, safeDuration - windowSec);
  const stride = targetCount > 1 ? usableSpan / (targetCount - 1) : 0;

  const plans: AudioChunkPlan[] = [];
  for (let i = 0; i < targetCount; i++) {
    const startSec =
      i === targetCount - 1
        ? Math.max(0, safeDuration - windowSec)
        : Math.min(Math.max(0, Math.round(i * stride)), Math.max(0, safeDuration - 10));
    const endSec = Math.min(safeDuration, startSec + windowSec);
    plans.push({ index: i, startSec, endSec });
  }

  return plans;
}

/**
 * Fallback byte-range chunk planner when a massive file (e.g., 500 MB - 2 GB MP3/OGG/M4A)
 * exceeds browser AudioContext decode RAM. Each slice is guaranteed <= maxChunkBytes (~2.2 MB).
 */
export function planByteSliceChunks(
  fileSizeBytes: number,
  durationSec: number,
  maxChunkBytes = MAX_VERCEL_SAFE_CHUNK_BYTES,
  maxChunks = 36
): ByteSliceChunkPlan[] {
  const safeSize = Math.max(1, Math.floor(fileSizeBytes));
  const safeDuration = Math.max(1, durationSec);
  const sliceSize = Math.max(64 * 1024, Math.floor(maxChunkBytes));

  if (safeSize <= sliceSize) {
    return [
      {
        index: 0,
        startByte: 0,
        endByte: safeSize,
        startSec: 0,
        endSec: Math.round(safeDuration),
      },
    ];
  }

  const totalPossibleChunks = Math.ceil(safeSize / sliceSize);
  const count = Math.min(maxChunks, totalPossibleChunks);
  const usableBytes = Math.max(1, safeSize - sliceSize);
  const byteStride = count > 1 ? usableBytes / (count - 1) : 0;

  const plans: ByteSliceChunkPlan[] = [];
  for (let i = 0; i < count; i++) {
    const startByte = Math.min(Math.floor(i * byteStride), Math.max(0, safeSize - 1024));
    const endByte = Math.min(safeSize, startByte + sliceSize);
    const startSec = Math.round((startByte / safeSize) * safeDuration);
    const endSec = Math.max(startSec + 1, Math.round((endByte / safeSize) * safeDuration));
    plans.push({
      index: i,
      startByte,
      endByte,
      startSec,
      endSec,
    });
  }

  return plans;
}

/**
 * Parses a RIFF PCM WAV header from the first bytes of a file so even multi-GB WAV sets
 * can be sliced and downsampled window-by-window without loading the full file into memory.
 */
export function parseWavHeader(bytes: Uint8Array, totalFileSize?: number): WavHeaderInfo | null {
  if (bytes.byteLength < 44) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const ascii = (offset: number, len: number) =>
    String.fromCharCode(...bytes.slice(offset, offset + len));

  if (ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WAVE') {
    return null;
  }

  let offset = 12;
  let audioFormat = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let byteRate = 0;
  let blockAlign = 0;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= bytes.byteLength) {
    const chunkId = ascii(offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);

    if (chunkId === 'fmt ' && offset + 24 <= bytes.byteLength) {
      audioFormat = view.getUint16(offset + 8, true);
      numChannels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      byteRate = view.getUint32(offset + 16, true);
      blockAlign = view.getUint16(offset + 20, true);
      bitsPerSample = view.getUint16(offset + 22, true);
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataSize = chunkSize;
      break;
    }

    offset += 8 + chunkSize + (chunkSize % 2);
  }

  // Only support uncompressed PCM (1) or IEEE float (3) with valid geometry
  if (
    (audioFormat !== 1 && audioFormat !== 3) ||
    numChannels < 1 ||
    sampleRate < 8000 ||
    byteRate <= 0 ||
    blockAlign <= 0 ||
    dataOffset < 0
  ) {
    return null;
  }

  const effectiveDataSize =
    totalFileSize && totalFileSize > dataOffset
      ? Math.min(dataSize || totalFileSize - dataOffset, totalFileSize - dataOffset)
      : dataSize;

  if (effectiveDataSize <= 0) return null;

  return {
    audioFormat,
    numChannels,
    sampleRate,
    bitsPerSample,
    byteRate,
    blockAlign,
    dataOffset,
    dataSize: effectiveDataSize,
    durationSec: effectiveDataSize / byteRate,
  };
}

/**
 * Downsamples one or more channel arrays in [startSample, endSample) into mono PCM floats
 * at targetSampleRate using linear interpolation.
 */
export function downsampleToMono(
  channels: Float32Array[],
  sourceSampleRate: number,
  targetSampleRate: number,
  startSample: number,
  endSample: number
): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  const clampedStart = Math.max(0, Math.floor(startSample));
  const clampedEnd = Math.min(channels[0].length, Math.floor(endSample));
  const srcLen = Math.max(0, clampedEnd - clampedStart);
  if (srcLen === 0) return new Float32Array(0);

  const ratio = sourceSampleRate / targetSampleRate;
  const outLen = Math.max(1, Math.floor(srcLen / ratio));
  const out = new Float32Array(outLen);
  const chCount = channels.length;

  for (let i = 0; i < outLen; i++) {
    const srcPos = clampedStart + i * ratio;
    const idx0 = Math.min(clampedEnd - 1, Math.floor(srcPos));
    const idx1 = Math.min(clampedEnd - 1, idx0 + 1);
    const frac = srcPos - idx0;

    let sum = 0;
    for (let c = 0; c < chCount; c++) {
      const ch = channels[c];
      sum += ch[idx0] * (1 - frac) + ch[idx1] * frac;
    }
    out[i] = sum / chCount;
  }

  return out;
}

/**
 * Encodes mono float samples [-1, 1] into a standard 16-bit PCM WAV byte buffer.
 */
export function encodeMonoWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // ByteRate
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

/**
 * Lightweight onset-energy autocorrelation BPM estimator (range 84-168 BPM)
 * giving Gemini a real measured physical tempo anchor for every audio chunk.
 */
export function estimateWindowBpm(samples: Float32Array, sampleRate: number): number | null {
  if (samples.length < sampleRate * 6) return null;

  const hopSize = Math.max(128, Math.floor(sampleRate / 100)); // ~100 frames/sec
  const frameCount = Math.floor(samples.length / hopSize);
  if (frameCount < 400) return null;

  const energies = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    let sumSq = 0;
    const base = f * hopSize;
    for (let j = 0; j < hopSize; j++) {
      const s = samples[base + j];
      sumSq += s * s;
    }
    energies[f] = Math.sqrt(sumSq / hopSize);
  }

  // Positive first-order flux (kick/transient onsets)
  const flux = new Float32Array(frameCount);
  let meanFlux = 0;
  for (let f = 1; f < frameCount; f++) {
    const diff = energies[f] - energies[f - 1];
    flux[f] = diff > 0 ? diff : 0;
    meanFlux += flux[f];
  }
  meanFlux /= frameCount;
  if (meanFlux < 0.001) return null; // near silence

  const fps = sampleRate / hopSize;
  const minLag = Math.floor((60 / 168) * fps);
  const maxLag = Math.ceil((60 / 84) * fps);

  let bestLag = -1;
  let bestScore = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    const limit = frameCount - lag;
    for (let i = 0; i < limit; i++) {
      corr += flux[i] * flux[i + lag];
    }
    // Slight preference for typical club tempos (115-145 BPM) to avoid half/double-time errors
    const candidateBpm = (60 * fps) / lag;
    const clubWeight =
      candidateBpm >= 114 && candidateBpm <= 148
        ? 1.12
        : candidateBpm >= 95 && candidateBpm <= 160
          ? 1.0
          : 0.9;
    const score = (corr / limit) * clubWeight;
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  if (bestLag <= 0) return null;
  let bpm = (60 * fps) / bestLag;
  while (bpm < 84) bpm *= 2;
  while (bpm > 168) bpm /= 2;
  return Math.round(bpm * 10) / 10;
}

function normalizeTokenString(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\((original|extended|club|radio|dub|mix|edit|remix|vip|version)[^)]*\)/gi, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSimilarity(a: string, b: string): number {
  const na = normalizeTokenString(a);
  const nb = normalizeTokenString(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.85;

  const setA = new Set(na.split(' ').filter((w) => w.length > 1));
  const setB = new Set(nb.split(' ').filter((w) => w.length > 1));
  if (setA.size === 0 || setB.size === 0) return 0;

  let overlap = 0;
  for (const w of setA) {
    if (setB.has(w)) overlap++;
  }
  return overlap / (setA.size + setB.size - overlap);
}

function isGenericUnidentifiedLabel(artist: string, title: string): boolean {
  const combined = normalizeTokenString(`${artist} ${title}`);
  return (
    combined === '' ||
    /\b(artista id|id track|sin identificar|sin huella|tramo instrumental|corte instrumental|unknown|unidentified)\b/.test(
      combined
    ) ||
    normalizeTokenString(artist) === 'id' ||
    normalizeTokenString(title) === 'id'
  );
}

/**
 * Chronologically merges and deduplicates candidate tracks extracted across overlapping
 * or adjacent audio chunks, preserving earliest start timestamp, real acoustic fingerprint
 * metadata, and distinct unidentified cuts across different moments of the set.
 */
export function mergeAnalyzedTrackChunks(
  candidates: ChunkTrackCandidate[]
): ChunkTrackCandidate[] {
  const sorted = [...candidates].sort((a, b) => a.timestampSec - b.timestampSec);
  const merged: ChunkTrackCandidate[] = [];

  for (const item of sorted) {
    const prev = merged[merged.length - 1];
    if (!prev) {
      merged.push({ ...item });
      continue;
    }

    const timeGap = Math.abs(item.timestampSec - prev.timestampSec);
    const prevGeneric = isGenericUnidentifiedLabel(prev.artist, prev.title);
    const itemGeneric = isGenericUnidentifiedLabel(item.artist, item.title);
    const titleSim = tokenSimilarity(item.title, prev.title);
    const fullSim = tokenSimilarity(
      `${item.artist} ${item.title}`,
      `${prev.artist} ${prev.title}`
    );
    const lyricsSim =
      item.heardLyrics && prev.heardLyrics
        ? tokenSimilarity(item.heardLyrics, prev.heardLyrics)
        : 0;

    let isSameTrack = false;
    if (prevGeneric && itemGeneric) {
      // Never collapse separate unidentified instrumental tracks spaced apart in the set
      isSameTrack = timeGap <= 90;
    } else if (!prevGeneric && !itemGeneric) {
      isSameTrack =
        (timeGap <= 210 && (fullSim >= 0.58 || titleSim >= 0.78)) ||
        (timeGap <= 150 && lyricsSim >= 0.65);
    } else {
      // Only merge a generic cut with a real track if they are from the same immediate window
      isSameTrack = timeGap <= 45;
    }

    if (isSameTrack) {
      const prevScore =
        prev.confidence + (prev.fingerprintProvider ? 50 : 0) - (prevGeneric ? 40 : 0);
      const itemScore =
        item.confidence + (item.fingerprintProvider ? 50 : 0) - (itemGeneric ? 40 : 0);
      const keepNewMeta = itemScore > prevScore;
      const combinedLyrics = [prev.heardLyrics, item.heardLyrics]
        .filter(Boolean)
        .filter((v, idx, arr) => arr.indexOf(v) === idx)
        .join(' / ');
      const combinedClues = [prev.sonicClues, item.sonicClues]
        .filter(Boolean)
        .filter((v, idx, arr) => arr.indexOf(v) === idx)
        .join('; ');

      merged[merged.length - 1] = {
        ...(keepNewMeta ? item : prev),
        timestampSec: Math.min(prev.timestampSec, item.timestampSec),
        timestamp: prev.timestampSec <= item.timestampSec ? prev.timestamp : item.timestamp,
        confidence: Math.max(prev.confidence, item.confidence),
        label: (keepNewMeta ? item.label : prev.label) || prev.label || item.label,
        year: (keepNewMeta ? item.year : prev.year) || prev.year || item.year,
        fingerprintProvider:
          (keepNewMeta ? item.fingerprintProvider : prev.fingerprintProvider) ||
          prev.fingerprintProvider ||
          item.fingerprintProvider,
        directSpotifyUrl:
          (keepNewMeta ? item.directSpotifyUrl : prev.directSpotifyUrl) ||
          prev.directSpotifyUrl ||
          item.directSpotifyUrl,
        directYoutubeUrl:
          (keepNewMeta ? item.directYoutubeUrl : prev.directYoutubeUrl) ||
          prev.directYoutubeUrl ||
          item.directYoutubeUrl,
        directAppleMusicUrl:
          (keepNewMeta ? item.directAppleMusicUrl : prev.directAppleMusicUrl) ||
          prev.directAppleMusicUrl ||
          item.directAppleMusicUrl,
        heardLyrics: combinedLyrics || undefined,
        sonicClues: combinedClues || undefined,
      };
    } else {
      merged.push({ ...item });
    }
  }

  return merged;
}

/**
 * Reads audio duration via HTMLAudioElement metadata without decoding the entire file into RAM.
 */
async function probeMediaDuration(file: File): Promise<number | null> {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = 'metadata';

    const cleanup = () => {
      URL.revokeObjectURL(url);
      audio.removeAttribute('src');
      audio.load();
    };

    const timer = window.setTimeout(() => {
      cleanup();
      resolve(null);
    }, 6000);

    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null;
      cleanup();
      resolve(dur);
    };

    audio.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(null);
    };

    audio.src = url;
  });
}

function decodeRawWavPcmSliceToMono(
  bytes: Uint8Array,
  info: WavHeaderInfo
): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const frameCount = Math.floor(bytes.byteLength / info.blockAlign);
  const mono = new Float32Array(frameCount);
  const bytesPerSample = info.bitsPerSample / 8;

  for (let f = 0; f < frameCount; f++) {
    let sum = 0;
    const frameOffset = f * info.blockAlign;
    for (let c = 0; c < info.numChannels; c++) {
      const sampleOffset = frameOffset + c * bytesPerSample;
      let val = 0;
      if (info.audioFormat === 3 && info.bitsPerSample === 32) {
        val = view.getFloat32(sampleOffset, true);
      } else if (info.bitsPerSample === 16) {
        val = view.getInt16(sampleOffset, true) / 32768;
      } else if (info.bitsPerSample === 24) {
        const b0 = bytes[sampleOffset];
        const b1 = bytes[sampleOffset + 1];
        const b2 = bytes[sampleOffset + 2];
        let int24 = b0 | (b1 << 8) | (b2 << 16);
        if (int24 & 0x800000) int24 |= ~0xffffff;
        val = int24 / 8388608;
      } else if (info.bitsPerSample === 8) {
        val = (bytes[sampleOffset] - 128) / 128;
      } else if (info.bitsPerSample === 32) {
        val = view.getInt32(sampleOffset, true) / 2147483648;
      }
      sum += val;
    }
    mono[f] = sum / info.numChannels;
  }

  return mono;
}

/**
 * Browser-side unlimited-size extractor:
 * 1. If a decoded AudioBuffer is available, extracts crisp 16kHz mono WAV windows (<= 1.92 MB each)
 *    with real onset BPM estimation.
 * 2. If the file is a huge WAV (> RAM limit), reads only the exact PCM byte windows via File.slice()
 *    and encodes compact 16kHz mono WAV windows (zero RAM crash even on 2 GB WAVs!).
 * 3. Otherwise (giant MP3/OGG/M4A/FLAC), slices File directly into <= 2.2 MB byte-range segments
 *    mapped to exact session timestamps.
 */
export async function extractAudioChunksFromFile(
  file: File,
  decodedBuffer: AudioBuffer | null,
  onStatus?: (msg: string) => void
): Promise<{ durationSec: number; chunks: ExtractedAudioChunk[] }> {
  // Strategy 1: Decoded AudioBuffer -> exact 16 kHz mono WAV windows + measured BPM
  if (decodedBuffer && decodedBuffer.duration > 0) {
    onStatus?.('Segmentando audio en bloques de alta precisión...');
    const durationSec = Math.round(decodedBuffer.duration);
    const plans = planAudioChunks(durationSec);
    const channels: Float32Array[] = [];
    const chLimit = Math.min(decodedBuffer.numberOfChannels, 2);
    for (let c = 0; c < chLimit; c++) {
      channels.push(decodedBuffer.getChannelData(c));
    }

    const chunks: ExtractedAudioChunk[] = plans.map((plan) => {
      const startSample = Math.floor(plan.startSec * decodedBuffer.sampleRate);
      const endSample = Math.floor(plan.endSec * decodedBuffer.sampleRate);
      const mono16k = downsampleToMono(
        channels,
        decodedBuffer.sampleRate,
        TARGET_ANALYSIS_SAMPLE_RATE,
        startSample,
        endSample
      );
      const detectedBpm = estimateWindowBpm(mono16k, TARGET_ANALYSIS_SAMPLE_RATE);
      const wavBytes = encodeMonoWav(mono16k, TARGET_ANALYSIS_SAMPLE_RATE);
      const wavBuffer = wavBytes.buffer.slice(
        wavBytes.byteOffset,
        wavBytes.byteOffset + wavBytes.byteLength
      ) as ArrayBuffer;
      const blob = new Blob([wavBuffer], { type: 'audio/wav' });
      return {
        index: plan.index,
        startSec: plan.startSec,
        endSec: plan.endSec,
        blob,
        mimeType: 'audio/wav',
        fileName: `chunk_${plan.index + 1}.wav`,
        detectedBpm,
      };
    });

    return { durationSec, chunks };
  }

  // Strategy 2: Streaming PCM WAV reader for gigantic WAV files (e.g., 300 MB - 2 GB)
  const headBytes = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  const wavInfo = parseWavHeader(headBytes, file.size);
  if (wavInfo && wavInfo.durationSec > 1) {
    onStatus?.('Leyendo sesión WAV de gran tamaño por tramos sin usar memoria...');
    const durationSec = Math.round(wavInfo.durationSec);
    const plans = planAudioChunks(durationSec);
    const chunks: ExtractedAudioChunk[] = [];

    for (const plan of plans) {
      const startFrame = Math.floor(plan.startSec * wavInfo.sampleRate);
      const endFrame = Math.floor(plan.endSec * wavInfo.sampleRate);
      const byteStart = wavInfo.dataOffset + startFrame * wavInfo.blockAlign;
      const byteEnd = Math.min(
        wavInfo.dataOffset + wavInfo.dataSize,
        wavInfo.dataOffset + endFrame * wavInfo.blockAlign
      );
      if (byteEnd <= byteStart) continue;

      const sliceBytes = new Uint8Array(await file.slice(byteStart, byteEnd).arrayBuffer());
      const rawMono = decodeRawWavPcmSliceToMono(sliceBytes, wavInfo);
      const mono16k = downsampleToMono(
        [rawMono],
        wavInfo.sampleRate,
        TARGET_ANALYSIS_SAMPLE_RATE,
        0,
        rawMono.length
      );
      const detectedBpm = estimateWindowBpm(mono16k, TARGET_ANALYSIS_SAMPLE_RATE);
      const wavBytes = encodeMonoWav(mono16k, TARGET_ANALYSIS_SAMPLE_RATE);
      const wavBuffer = wavBytes.buffer.slice(
        wavBytes.byteOffset,
        wavBytes.byteOffset + wavBytes.byteLength
      ) as ArrayBuffer;
      chunks.push({
        index: plan.index,
        startSec: plan.startSec,
        endSec: plan.endSec,
        blob: new Blob([wavBuffer], { type: 'audio/wav' }),
        mimeType: 'audio/wav',
        fileName: `chunk_${plan.index + 1}.wav`,
        detectedBpm,
      });
    }

    if (chunks.length > 0) {
      return { durationSec, chunks };
    }
  }

  // Strategy 3: Zero-RAM direct byte-range slicing (MP3 / OGG / AAC / M4A of any size, e.g., 130 MB - 2 GB)
  // Every slice is strictly <= 480 KB (~15-20s, ideal for ACRCloud/AudD fingerprinting & proxy-safe) and frame-aligned for MP3.
  onStatus?.('Dividiendo archivo grande en bloques ligeros (< 480 KB) cada ~2 min sin usar RAM...');
  const probedDuration = await probeMediaDuration(file);
  // Estimate ~256 kbps (32 KB/s) if browser metadata isn't available
  const durationSec = Math.max(
    15,
    Math.round(probedDuration ?? file.size / (32 * 1024))
  );
  const targetChunks = Math.min(36, Math.max(18, Math.ceil(durationSec / 120)));
  const bytePlans = planByteSliceChunks(
    file.size,
    durationSec,
    MAX_VERCEL_SAFE_CHUNK_BYTES,
    targetChunks
  );
  const mimeType = normalizeAudioMimeType(file.type, file.name);
  const extMatch = file.name.match(/\.([a-z0-9]+)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'mp3';
  const isMp3 = mimeType === 'audio/mpeg' || ext === 'mp3';

  const chunks: ExtractedAudioChunk[] = [];
  for (const bp of bytePlans) {
    let sliceStart = bp.startByte;
    // Align mid-file MP3 slices onto a valid MPEG sync frame so Gemini decodes cleanly
    if (isMp3 && sliceStart > 0) {
      const probeSlice = file.slice(sliceStart, Math.min(bp.endByte, sliceStart + 16 * 1024));
      try {
        const probeBytes = new Uint8Array(await probeSlice.arrayBuffer());
        const offset = alignMp3FrameOffset(probeBytes);
        if (offset > 0 && sliceStart + offset + 32 * 1024 < bp.endByte) {
          sliceStart += offset;
        }
      } catch {
        // Proceed with original boundary
      }
    }

    chunks.push({
      index: bp.index,
      startSec: bp.startSec,
      endSec: bp.endSec,
      blob: file.slice(sliceStart, bp.endByte, mimeType),
      mimeType,
      fileName: `chunk_${bp.index + 1}.${ext}`,
      detectedBpm: null,
    });
  }

  return { durationSec, chunks };
}
