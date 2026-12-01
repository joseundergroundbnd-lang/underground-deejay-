import crypto from 'node:crypto';

export type FingerprintProvider = 'acrcloud' | 'audd';

export interface FingerprintMatch {
  provider: FingerprintProvider;
  artist: string;
  title: string;
  album?: string;
  label?: string;
  year?: string;
  genre?: string;
  confidence: number;
  playOffsetSec?: number;
  spotifyUrl?: string;
  youtubeUrl?: string;
  appleMusicUrl?: string;
}

export interface FingerprintAttemptResult {
  match: FingerprintMatch | null;
  provider: FingerprintProvider | null;
  statusCode?: number;
  diagnostic?: string;
}

export function getConfiguredFingerprintProvider(): FingerprintProvider | null {
  const hasAcr = Boolean(
    process.env.ACRCLOUD_HOST?.trim() &&
      process.env.ACRCLOUD_ACCESS_KEY?.trim() &&
      process.env.ACRCLOUD_ACCESS_SECRET?.trim()
  );
  if (hasAcr) return 'acrcloud';
  if (process.env.AUDD_API_KEY?.trim()) return 'audd';
  return null;
}

/**
 * Generates the official ACRCloud Identify v1 HMAC-SHA1 signature.
 */
export function buildAcrCloudSignature(
  accessKey: string,
  accessSecret: string,
  timestamp: string
): string {
  const stringToSign = ['POST', '/v1/identify', accessKey, 'audio', '1', timestamp].join('\n');
  return crypto
    .createHmac('sha1', accessSecret)
    .update(Buffer.from(stringToSign, 'utf-8'))
    .digest('base64');
}

/**
 * Parses an ACRCloud /v1/identify JSON response into a normalized FingerprintMatch.
 */
export function parseAcrCloudResponse(payload: unknown): FingerprintMatch | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as {
    status?: { code?: number; msg?: string };
    metadata?: {
      music?: Array<{
        title?: string;
        artists?: Array<{ name?: string }>;
        album?: { name?: string };
        label?: string;
        release_date?: string;
        genres?: Array<{ name?: string }>;
        score?: number;
        play_offset_ms?: number;
        external_metadata?: {
          spotify?: { track?: { id?: string } };
          youtube?: { vid?: string };
        };
      }>;
    };
  };

  if (obj.status?.code !== 0) return null;
  const candidates = (obj.metadata?.music ?? []).filter((m) => Boolean(m?.title?.trim()));
  if (candidates.length === 0) return null;

  // Prefer the highest-scoring recognized track
  candidates.sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));
  const best = candidates[0];
  if (!best?.title) return null;

  const artists = (best.artists ?? [])
    .map((a) => a.name?.trim())
    .filter((name): name is string => Boolean(name));
  const artist = artists.length > 0 ? artists.join(', ') : 'Unknown Artist';
  const title = best.title.trim();
  const year = best.release_date?.match(/\b(19|20)\d{2}\b/)?.[0];
  const spotifyId = best.external_metadata?.spotify?.track?.id?.trim();
  const youtubeVid = best.external_metadata?.youtube?.vid?.trim();
  const rawScore = Number(best.score);

  return {
    provider: 'acrcloud',
    artist,
    title,
    album: best.album?.name?.trim() || undefined,
    label: best.label?.trim() || undefined,
    year,
    genre: best.genres?.[0]?.name?.trim() || undefined,
    confidence: Number.isFinite(rawScore) ? Math.max(70, Math.min(100, Math.round(rawScore))) : 95,
    playOffsetSec:
      typeof best.play_offset_ms === 'number' && Number.isFinite(best.play_offset_ms)
        ? Math.round(best.play_offset_ms / 1000)
        : undefined,
    spotifyUrl: spotifyId ? `https://open.spotify.com/track/${spotifyId}` : undefined,
    youtubeUrl: youtubeVid ? `https://www.youtube.com/watch?v=${youtubeVid}` : undefined,
  };
}

/**
 * Parses an AudD (https://api.audd.io/) JSON response into a normalized FingerprintMatch.
 */
export function parseAudDResponse(payload: unknown): FingerprintMatch | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as {
    status?: string;
    result?: {
      artist?: string;
      title?: string;
      album?: string;
      label?: string;
      release_date?: string;
      timecode?: string;
      spotify?: {
        id?: string;
        external_urls?: { spotify?: string };
      };
      apple_music?: {
        url?: string;
        genreNames?: string[];
      };
    } | null;
  };

  if (obj.status !== 'success' || !obj.result) return null;
  const r = obj.result;
  if (!r.title || !r.title.trim()) return null;
  const artist = r.artist?.trim() || 'Unknown Artist';
  const title = r.title.trim();
  const year = r.release_date?.match(/\b(19|20)\d{2}\b/)?.[0];
  const spotifyUrl =
    r.spotify?.external_urls?.spotify?.trim() ||
    (r.spotify?.id ? `https://open.spotify.com/track/${r.spotify.id}` : undefined);

  return {
    provider: 'audd',
    artist,
    title,
    album: r.album?.trim() || undefined,
    label: r.label?.trim() || undefined,
    year,
    genre: r.apple_music?.genreNames?.[0]?.trim() || undefined,
    confidence: 96,
    spotifyUrl,
    appleMusicUrl: r.apple_music?.url?.trim() || undefined,
  };
}

/**
 * Builds a clean secondary sub-window starting at ~40% of an audio buffer
 * so ACRCloud (which only inspects the first ~12s) still catches the track
 * if the start of the chunk was a quiet breakdown or DJ transition.
 */
function buildSecondaryProbeBuffer(audioBuffer: Buffer, mimeType: string): Buffer | null {
  if (audioBuffer.byteLength < 220 * 1024) return null;

  // Case 1: Standard RIFF WAV -> slice second half of PCM data with a valid RIFF header
  if (
    audioBuffer.byteLength > 44 &&
    audioBuffer.toString('ascii', 0, 4) === 'RIFF' &&
    audioBuffer.toString('ascii', 8, 12) === 'WAVE'
  ) {
    const numChannels = audioBuffer.readUInt16LE(22) || 1;
    const sampleRate = audioBuffer.readUInt32LE(24) || 16000;
    const bitsPerSample = audioBuffer.readUInt16LE(34) || 16;
    const blockAlign = Math.max(2, (numChannels * bitsPerSample) / 8);

    // Find 'data' chunk
    let offset = 12;
    let dataStart = 44;
    let dataSize = audioBuffer.byteLength - 44;
    while (offset + 8 <= audioBuffer.byteLength) {
      const id = audioBuffer.toString('ascii', offset, offset + 4);
      const size = audioBuffer.readUInt32LE(offset + 4);
      if (id === 'data') {
        dataStart = offset + 8;
        dataSize = Math.min(size, audioBuffer.byteLength - dataStart);
        break;
      }
      offset += 8 + size + (size % 2);
    }

    const pcmStart = Math.floor((dataSize * 0.38) / blockAlign) * blockAlign;
    const pcmSlice = audioBuffer.subarray(dataStart + pcmStart, dataStart + dataSize);
    if (pcmSlice.byteLength < sampleRate * blockAlign * 4) return null;

    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + pcmSlice.byteLength, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(numChannels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(sampleRate * blockAlign, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitsPerSample, 34);
    header.write('data', 36);
    header.writeUInt32LE(pcmSlice.byteLength, 40);
    return Buffer.concat([header, pcmSlice]);
  }

  // Case 2: MP3 -> align to a valid MPEG sync header near 40% of the buffer
  if (mimeType === 'audio/mpeg') {
    const startSearch = Math.floor(audioBuffer.byteLength * 0.4);
    const limit = Math.min(audioBuffer.byteLength - 4, startSearch + 16 * 1024);
    for (let i = startSearch; i < limit; i++) {
      if (audioBuffer[i] === 0xff && (audioBuffer[i + 1] & 0xe0) === 0xe0) {
        const versionBits = (audioBuffer[i + 1] >> 3) & 0x03;
        const layerBits = (audioBuffer[i + 1] >> 1) & 0x03;
        const bitrateIdx = (audioBuffer[i + 2] >> 4) & 0x0f;
        const sampleRateIdx = (audioBuffer[i + 2] >> 2) & 0x03;
        if (
          versionBits !== 0x01 &&
          layerBits !== 0x00 &&
          bitrateIdx !== 0x00 &&
          bitrateIdx !== 0x0f &&
          sampleRateIdx !== 0x03
        ) {
          const tail = audioBuffer.subarray(i);
          return tail.byteLength >= 64 * 1024 ? tail : null;
        }
      }
    }
  }

  return null;
}

function explainAcrStatus(code: number | undefined, msg: string | undefined): string | undefined {
  switch (code) {
    case 0:
      return undefined;
    case 1001:
      return undefined; // Normal "No result" for an instrumental / transition clip
    case 2004:
      return 'ACRCloud no pudo decodificar este formato de audio (prueba en MP3 o WAV estándar).';
    case 3001:
      return 'ACRCloud rechazó el Access Key (código 3001). Revisa ACRCLOUD_ACCESS_KEY en Vercel y haz Redeploy.';
    case 3003:
      return 'ACRCloud alcanzó el límite de peticiones de tu plan (código 3003).';
    case 3014:
      return 'Firma ACRCloud inválida (código 3014). Revisa ACRCLOUD_ACCESS_SECRET en Vercel y haz Redeploy.';
    case 3016:
      return 'El proyecto de ACRCloud no tiene el bucket "ACRCloud Music" activo (código 3016).';
    default:
      return code ? `ACRCloud devolvió código ${code}${msg ? `: ${msg}` : ''}.` : undefined;
  }
}

async function callAcrCloudOnce(
  host: string,
  accessKey: string,
  accessSecret: string,
  sampleBuf: Buffer,
  fileName: string,
  mimeType: string
): Promise<{ match: FingerprintMatch | null; statusCode?: number; statusMsg?: string }> {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = buildAcrCloudSignature(accessKey, accessSecret, timestamp);

  const form = new FormData();
  const sampleArrayBuffer = sampleBuf.buffer.slice(
    sampleBuf.byteOffset,
    sampleBuf.byteOffset + sampleBuf.byteLength
  ) as ArrayBuffer;
  form.append('sample', new Blob([sampleArrayBuffer], { type: mimeType }), fileName);
  form.append('sample_bytes', String(sampleBuf.byteLength));
  form.append('access_key', accessKey);
  form.append('data_type', 'audio');
  form.append('signature_version', '1');
  form.append('signature', signature);
  form.append('timestamp', timestamp);

  const res = await fetch(`https://${host}/v1/identify`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    return { match: null, statusCode: res.status, statusMsg: `HTTP ${res.status}` };
  }
  const json = (await res.json()) as { status?: { code?: number; msg?: string } };
  const match = parseAcrCloudResponse(json);
  return {
    match,
    statusCode: json?.status?.code,
    statusMsg: json?.status?.msg,
  };
}

async function queryAcrCloud(
  audioBuffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<FingerprintAttemptResult> {
  const host = process.env.ACRCLOUD_HOST?.trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/v1\/identify.*$/i, '')
    .replace(/\/+$/, '');
  const accessKey = process.env.ACRCLOUD_ACCESS_KEY?.trim();
  const accessSecret = process.env.ACRCLOUD_ACCESS_SECRET?.trim();
  if (!host || !accessKey || !accessSecret) {
    return { match: null, provider: null };
  }

  // Pass 1: Leading window (<= 480 KB, ~12-15s)
  const primaryBuf =
    audioBuffer.byteLength > 480 * 1024 ? audioBuffer.subarray(0, 480 * 1024) : audioBuffer;
  const first = await callAcrCloudOnce(host, accessKey, accessSecret, primaryBuf, fileName, mimeType);
  if (first.match) {
    return { match: first.match, provider: 'acrcloud', statusCode: 0 };
  }

  // Pass 2: If ACRCloud simply returned 1001 (No result), probe the second half of the chunk
  // in case the first 10 seconds fell on a beat-only intro or DJ crossfade!
  if (first.statusCode === 1001) {
    const secondaryBuf = buildSecondaryProbeBuffer(audioBuffer, mimeType);
    if (secondaryBuf) {
      const second = await callAcrCloudOnce(
        host,
        accessKey,
        accessSecret,
        secondaryBuf,
        fileName,
        mimeType
      );
      if (second.match) {
        return { match: second.match, provider: 'acrcloud', statusCode: 0 };
      }
      return {
        match: null,
        provider: 'acrcloud',
        statusCode: second.statusCode,
        diagnostic: explainAcrStatus(second.statusCode, second.statusMsg),
      };
    }
  }

  if (first.statusCode && first.statusCode !== 1001) {
    console.warn(`ACRCloud status ${first.statusCode}: ${first.statusMsg || ''}`);
  }

  return {
    match: null,
    provider: 'acrcloud',
    statusCode: first.statusCode,
    diagnostic: explainAcrStatus(first.statusCode, first.statusMsg),
  };
}

async function queryAudD(
  audioBuffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<FingerprintAttemptResult> {
  const apiToken = process.env.AUDD_API_KEY?.trim();
  if (!apiToken) return { match: null, provider: null };

  // AudD optimal clip is ~12-18s (~300-600 KB)
  const sampleBuf =
    audioBuffer.byteLength > 600 * 1024 ? audioBuffer.subarray(0, 600 * 1024) : audioBuffer;
  const sampleArrayBuffer = sampleBuf.buffer.slice(
    sampleBuf.byteOffset,
    sampleBuf.byteOffset + sampleBuf.byteLength
  ) as ArrayBuffer;

  const form = new FormData();
  form.append('api_token', apiToken);
  form.append('file', new Blob([sampleArrayBuffer], { type: mimeType }), fileName);
  form.append('return', 'spotify,apple_music');

  const res = await fetch('https://api.audd.io/', {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    return {
      match: null,
      provider: 'audd',
      statusCode: res.status,
      diagnostic: `AudD devolvió error HTTP ${res.status}.`,
    };
  }
  const json = (await res.json()) as { status?: string; error?: { error_message?: string } };
  const match = parseAudDResponse(json);
  return {
    match,
    provider: 'audd',
    diagnostic: json?.error?.error_message
      ? `AudD: ${json.error.error_message}`
      : undefined,
  };
}

/**
 * Runs real Shazam-grade acoustic fingerprinting against ACRCloud and/or AudD
 * and returns both any match and actionable diagnostics if credentials/format failed.
 */
export async function identifyAudioFingerprintDetailed(
  audioBuffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<FingerprintAttemptResult> {
  let lastResult: FingerprintAttemptResult = { match: null, provider: null };

  if (
    process.env.ACRCLOUD_HOST?.trim() &&
    process.env.ACRCLOUD_ACCESS_KEY?.trim() &&
    process.env.ACRCLOUD_ACCESS_SECRET?.trim()
  ) {
    try {
      const acr = await queryAcrCloud(audioBuffer, fileName, mimeType);
      if (acr.match) return acr;
      lastResult = acr;
    } catch (err) {
      console.warn('ACRCloud fingerprint request failed:', err);
      lastResult = {
        match: null,
        provider: 'acrcloud',
        diagnostic: 'No se pudo conectar con ACRCloud (comprueba ACRCLOUD_HOST sin https://).',
      };
    }
  }

  if (process.env.AUDD_API_KEY?.trim()) {
    try {
      const audd = await queryAudD(audioBuffer, fileName, mimeType);
      if (audd.match) return audd;
      lastResult = audd;
    } catch (err) {
      console.warn('AudD fingerprint request failed:', err);
      lastResult = {
        match: null,
        provider: 'audd',
        diagnostic: 'Error al conectar con AudD.',
      };
    }
  }

  return lastResult;
}

/**
 * Convenience helper returning just the FingerprintMatch (or null).
 */
export async function identifyAudioFingerprint(
  audioBuffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<FingerprintMatch | null> {
  const result = await identifyAudioFingerprintDetailed(audioBuffer, fileName, mimeType);
  return result.match;
}
