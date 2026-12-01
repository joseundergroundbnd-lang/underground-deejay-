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
    status?: { code?: number };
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
  const best = obj.metadata?.music?.[0];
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

async function queryAcrCloud(
  audioBuffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<FingerprintMatch | null> {
  const host = process.env.ACRCLOUD_HOST?.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const accessKey = process.env.ACRCLOUD_ACCESS_KEY?.trim();
  const accessSecret = process.env.ACRCLOUD_ACCESS_SECRET?.trim();
  if (!host || !accessKey || !accessSecret) return null;

  // ACRCloud works best on 10-15 seconds (~250-450 KB); trim larger buffers cleanly
  const sampleBuf =
    audioBuffer.byteLength > 520 * 1024 ? audioBuffer.subarray(0, 520 * 1024) : audioBuffer;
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
  if (!res.ok) return null;
  const json = (await res.json()) as unknown;
  return parseAcrCloudResponse(json);
}

async function queryAudD(
  audioBuffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<FingerprintMatch | null> {
  const apiToken = process.env.AUDD_API_KEY?.trim();
  if (!apiToken) return null;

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
  if (!res.ok) return null;
  const json = (await res.json()) as unknown;
  return parseAudDResponse(json);
}

/**
 * Runs real Shazam-grade acoustic fingerprinting against ACRCloud and/or AudD
 * whenever API credentials are configured in the environment.
 */
export async function identifyAudioFingerprint(
  audioBuffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<FingerprintMatch | null> {
  if (
    process.env.ACRCLOUD_HOST?.trim() &&
    process.env.ACRCLOUD_ACCESS_KEY?.trim() &&
    process.env.ACRCLOUD_ACCESS_SECRET?.trim()
  ) {
    try {
      const acr = await queryAcrCloud(audioBuffer, fileName, mimeType);
      if (acr) return acr;
    } catch (err) {
      console.warn('ACRCloud fingerprint request failed:', err);
    }
  }

  if (process.env.AUDD_API_KEY?.trim()) {
    try {
      const audd = await queryAudD(audioBuffer, fileName, mimeType);
      if (audd) return audd;
    } catch (err) {
      console.warn('AudD fingerprint request failed:', err);
    }
  }

  return null;
}
