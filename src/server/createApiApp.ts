import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  buildPlatformLinks,
  detectSocialPlatform,
  formatTimestamp,
  parseTimestampToSeconds,
} from '../utils/djMath.ts';
import {
  extractJsonLdTracksFromHtml,
  extractYouTubeChaptersFromHtml,
  formatFriendlyApiError,
  hydrateParsedTracks,
  mergeParsedTracklists,
  parseTracklistFromText,
  type ParsedLineTrack,
} from '../utils/tracklistParser.ts';
import { camelotToMusicalScale } from '../utils/mixCoach.ts';
import {
  normalizeAudioMimeType,
  type ChunkTrackCandidate,
} from '../utils/audioChunker.ts';
import {
  getConfiguredFingerprintProvider,
  identifyAudioFingerprintDetailed,
} from './audioFingerprint.ts';
import type { GroundingSource, MixSession, TrackItem } from '../types/dj.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'Falta la clave GEMINI_API_KEY en el servidor. Configúrala en Vercel (Settings > Environment Variables) o en Settings > Secrets para analizar sesiones con IA.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('No se pudo interpretar el formato de respuesta del análisis.');
  }
  return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
}

interface ScrapedPageMetadata {
  title?: string;
  author?: string;
  description?: string;
  genre?: string;
  durationSec?: number;
  structuredTracks?: ParsedLineTrack[];
  externalTracklistUrl?: string;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\\n/g, '\n')
    .replace(/\\u0026/g, '&');
}

function extractMetaContent(html: string, key: string): string | undefined {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`,
    'i'
  );
  const m = html.match(re);
  if (m?.[1]) return decodeHtmlEntities(m[1]).trim();
  const reRev = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`,
    'i'
  );
  const m2 = html.match(reRev);
  return m2?.[1] ? decodeHtmlEntities(m2[1]).trim() : undefined;
}

async function fetchPublicPageMetadata(
  url: string,
  platform: MixSession['platform']
): Promise<ScrapedPageMetadata> {
  const meta: ScrapedPageMetadata = {};
  let mcSectionTracks: ParsedLineTrack[] = [];

  // 1. Fast oEmbed lookup for YouTube / SoundCloud / Mixcloud
  try {
    let oembedUrl = '';
    if (platform === 'youtube') {
      oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    } else if (platform === 'soundcloud') {
      oembedUrl = `https://soundcloud.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    } else if (platform === 'mixcloud') {
      oembedUrl = `https://www.mixcloud.com/oembed/?url=${encodeURIComponent(url)}&format=json`;
    }

    // 1b. Free public Mixcloud API (zero Gemini quota — collect official sections + description without returning early!)
    if (platform === 'mixcloud') {
      try {
        const parsedUrl = new URL(url);
        const cleanPath = parsedUrl.pathname.replace(/^\/+|\/+$/g, '');
        if (cleanPath.includes('/')) {
          const mcResp = await fetch(`https://api.mixcloud.com/${cleanPath}/`, {
            signal: AbortSignal.timeout(5500),
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; UndergroundCrate/1.0)' },
          });
          if (mcResp.ok) {
            const mc = (await mcResp.json()) as {
              name?: string;
              user?: { name?: string };
              audio_length?: number;
              description?: string;
              tags?: Array<{ name?: string }>;
              sections?: Array<{
                start_time?: number;
                section_type?: string;
                track?: { name?: string; artist?: { name?: string } };
              }>;
            };
            if (mc.name) meta.title = mc.name.trim();
            if (mc.user?.name) meta.author = mc.user.name.trim();
            if (typeof mc.audio_length === 'number' && mc.audio_length > 0) {
              meta.durationSec = Math.round(mc.audio_length);
            }
            if (mc.description) meta.description = mc.description.trim();
            const firstTag = mc.tags?.find((t) => t.name && t.name.trim())?.name?.trim();
            if (firstTag) meta.genre = firstTag;

            mcSectionTracks = (mc.sections ?? [])
              .filter((s) => s.track?.name && s.track?.artist?.name)
              .map((s) => {
                const sec = Math.max(0, Math.round(Number(s.start_time) || 0));
                return {
                  timestampSec: sec,
                  timestamp: formatTimestamp(sec),
                  artist: String(s.track?.artist?.name || '').trim(),
                  title: String(s.track?.name || '').trim(),
                };
              });

            const mcDescTracks = meta.description ? parseTracklistFromText(meta.description) : [];
            const initialMerged = mergeParsedTracklists([mcSectionTracks, mcDescTracks]);
            if (initialMerged.length > 0) {
              meta.structuredTracks = initialMerged;
            }
          }
        }
      } catch {
        // Proceed to oEmbed/HTML fallback
      }
    }

    if (oembedUrl) {
      const resp = await fetch(oembedUrl, {
        signal: AbortSignal.timeout(4500),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; UndergroundCrate/1.0)' },
      });
      if (resp.ok) {
        const data = (await resp.json()) as { title?: string; author_name?: string };
        if (data.title) meta.title = data.title.trim();
        if (data.author_name) meta.author = data.author_name.trim();
      }
    }
  } catch {
    // Non-fatal; proceed to direct HTML fetch
  }

  // 2. Direct HTML metadata & YouTube shortDescription / chapter parsing
  try {
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(6500),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
      },
    });
    if (!resp.ok) return meta;
    const html = await resp.text();

    if (!meta.title) {
      meta.title =
        extractMetaContent(html, 'og:title') ||
        html.match(/<title>([^<]+)<\/title>/i)?.[1]?.replace(/\s*-\s*YouTube$/i, '').trim();
    }

    const ogDesc =
      extractMetaContent(html, 'og:description') ||
      extractMetaContent(html, 'description');

    if (platform === 'youtube') {
      const shortDescMatch = html.match(/"shortDescription":"((?:\\.|[^"\\])*)"/);
      if (shortDescMatch?.[1]) {
        try {
          meta.description = JSON.parse(`"${shortDescMatch[1]}"`) as string;
        } catch {
          meta.description = decodeHtmlEntities(shortDescMatch[1]);
        }
      }
      const lenMatch = html.match(/"lengthSeconds":"(\d+)"/);
      if (lenMatch?.[1]) {
        meta.durationSec = parseInt(lenMatch[1], 10);
      }
      if (!meta.author) {
        const authorMatch = html.match(/"author":"((?:\\.|[^"\\])*)"/);
        if (authorMatch?.[1]) {
          try {
            meta.author = JSON.parse(`"${authorMatch[1]}"`) as string;
          } catch {
            meta.author = authorMatch[1];
          }
        }
      }
    }

    if (platform === 'soundcloud') {
      const scMatch = html.match(/__sc_hydration\s*=\s*(\[[\s\S]*?\]);/);
      if (scMatch?.[1]) {
        try {
          const hydration = JSON.parse(scMatch[1]) as Array<{
            hydratable?: string;
            data?: {
              title?: string;
              description?: string;
              duration?: number;
              user?: { username?: string };
            };
          }>;
          const sound = hydration.find((item) => item.hydratable === 'sound')?.data;
          if (sound) {
            if (sound.title) meta.title = sound.title.trim();
            if (sound.user?.username) meta.author = sound.user.username.trim();
            if (typeof sound.duration === 'number' && sound.duration > 1000) {
              meta.durationSec = Math.round(sound.duration / 1000);
            }
            if (typeof sound.description === 'string' && sound.description.trim()) {
              meta.description = sound.description.trim();
            }
          }
        } catch {
          // Ignore malformed hydration JSON
        }
      }
    }

    if (!meta.description && ogDesc) {
      meta.description = ogDesc;
    }

    // Detect explicit 1001Tracklists / MixesDB / TrackID link inside description
    if (meta.description) {
      const extMatch = meta.description.match(
        /https?:\/\/(?:www\.)?(?:1001tracklists\.com|mixesdb\.com|trackid\.net)[^\s)]+/i
      );
      if (extMatch?.[0]) {
        meta.externalTracklistUrl = extMatch[0];
      }
    }

    const ytChapters = platform === 'youtube' ? extractYouTubeChaptersFromHtml(html) : [];
    const jsonLdTracks = extractJsonLdTracksFromHtml(html);
    const descTracks = meta.description ? parseTracklistFromText(meta.description) : [];

    const merged = mergeParsedTracklists([
      mcSectionTracks,
      ytChapters,
      descTracks,
      jsonLdTracks,
    ]);
    if (merged.length > 0) {
      meta.structuredTracks = merged;
    }
  } catch {
    // Some social platforms block direct scraping; keep anything collected from Mixcloud API / oEmbed
  }

  return meta;
}

interface RawTrackPayload {
  timestamp?: string;
  timestampSec?: number;
  title?: string;
  artist?: string;
  remix?: string;
  label?: string;
  year?: string;
  bpm?: number;
  camelotKey?: string;
  musicalKey?: string;
  genre?: string;
  energy?: number;
  confidence?: number;
  transitionNote?: string;
  fingerprintProvider?: 'acrcloud' | 'audd';
  directSpotifyUrl?: string;
  directYoutubeUrl?: string;
  directAppleMusicUrl?: string;
}

function normalizeSessionPayload(
  parsed: Record<string, unknown>,
  defaults: {
    platform: MixSession['platform'];
    sourceUrl?: string;
    uploadedFileName?: string;
    sources?: GroundingSource[];
    durationSec?: number;
  }
): MixSession {
  const rawTracks = Array.isArray(parsed.tracks)
    ? (parsed.tracks as RawTrackPayload[])
    : [];

  const tracks: TrackItem[] = rawTracks.map((t, index) => {
    const artist = String(t.artist || 'Artista ID').trim();
    const baseTitle = String(t.title || `ID Track ${index + 1}`).trim();
    const remixStr = t.remix ? String(t.remix).trim() : '';
    const title =
      remixStr && !baseTitle.toLowerCase().includes(remixStr.toLowerCase())
        ? `${baseTitle} (${remixStr})`
        : baseTitle;

    const timestampSec =
      typeof t.timestampSec === 'number' && Number.isFinite(t.timestampSec) && t.timestampSec >= 0
        ? Math.round(t.timestampSec)
        : parseTimestampToSeconds(String(t.timestamp || formatTimestamp(index * 240)).trim());

    const bpmNum = Number(t.bpm);
    const bpm =
      Number.isFinite(bpmNum) && bpmNum >= 60 && bpmNum <= 210
        ? Math.round(bpmNum * 10) / 10
        : 128;
    const energyNum = Number(t.energy);
    const energy = Number.isFinite(energyNum)
      ? Math.max(1, Math.min(10, Math.round(energyNum)))
      : 7;
    const confNum = Number(t.confidence);
    const confidence = Number.isFinite(confNum)
      ? Math.max(40, Math.min(100, Math.round(confNum)))
      : 88;
    const camelotKey = String(t.camelotKey || '8A').trim().toUpperCase();

    const validCamelot = /^(1[0-2]|[1-9])[AB]$/.test(camelotKey) ? camelotKey : '8A';
    const scaleInfo = camelotToMusicalScale(
      validCamelot,
      t.musicalKey ? String(t.musicalKey).trim() : undefined
    );

    const baseLinks = buildPlatformLinks(artist, title);
    const links = {
      ...baseLinks,
      spotify: t.directSpotifyUrl ? String(t.directSpotifyUrl).trim() : baseLinks.spotify,
      youtube: t.directYoutubeUrl ? String(t.directYoutubeUrl).trim() : baseLinks.youtube,
    };

    return {
      id: `trk-${Date.now()}-${index + 1}`,
      position: index + 1,
      timestamp: formatTimestamp(timestampSec),
      timestampSec,
      title,
      artist,
      label: t.label ? String(t.label).trim() : undefined,
      year: t.year ? String(t.year).trim() : undefined,
      bpm,
      camelotKey: validCamelot,
      musicalKey: t.musicalKey ? String(t.musicalKey).trim() : scaleInfo.shortKey,
      genre: String(t.genre || parsed.dominantGenre || 'Techno / House').trim(),
      energy,
      confidence,
      transitionNote: t.transitionNote ? String(t.transitionNote).trim() : undefined,
      links,
    };
  });

  const avgBpm =
    tracks.length > 0
      ? Math.round((tracks.reduce((sum, tr) => sum + tr.bpm, 0) / tracks.length) * 10) / 10
      : 128;

  const lastTrackSec = tracks.length > 0 ? tracks[tracks.length - 1].timestampSec + 270 : 3600;
  const durationSec =
    defaults.durationSec && defaults.durationSec > 0
      ? defaults.durationSec
      : Number(parsed.durationSec) > 0
        ? Number(parsed.durationSec)
        : lastTrackSec;

  return {
    id: `mix-${Date.now()}`,
    title: String(parsed.title || defaults.uploadedFileName || 'Sesión DJ Analizada').trim(),
    djName: String(parsed.djName || 'DJ Set').trim(),
    platform: defaults.platform,
    sourceUrl: defaults.sourceUrl,
    uploadedFileName: defaults.uploadedFileName,
    durationSec,
    durationLabel: formatTimestamp(durationSec),
    avgBpm,
    dominantGenre: String(parsed.dominantGenre || tracks[0]?.genre || 'Electronic').trim(),
    analyzedAt: new Date().toISOString(),
    summary: parsed.summary ? String(parsed.summary).trim() : undefined,
    tracks,
    sources: defaults.sources,
  };
}

const SESSION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    djName: { type: Type.STRING },
    dominantGenre: { type: Type.STRING },
    durationSec: { type: Type.NUMBER },
    summary: { type: Type.STRING },
    tracks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          timestamp: { type: Type.STRING },
          artist: { type: Type.STRING },
          title: { type: Type.STRING },
          label: { type: Type.STRING },
          year: { type: Type.STRING },
          bpm: { type: Type.NUMBER },
          camelotKey: { type: Type.STRING },
          musicalKey: { type: Type.STRING },
          genre: { type: Type.STRING },
          energy: { type: Type.INTEGER },
          confidence: { type: Type.INTEGER },
          transitionNote: { type: Type.STRING },
        },
        required: ['timestamp', 'artist', 'title', 'bpm', 'camelotKey', 'genre', 'energy'],
      },
    },
  },
  required: ['title', 'djName', 'dominantGenre', 'tracks'],
};

const CHUNK_TRACKS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    tracks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          offsetSec: { type: Type.NUMBER },
          artist: { type: Type.STRING },
          title: { type: Type.STRING },
          remix: { type: Type.STRING },
          label: { type: Type.STRING },
          year: { type: Type.STRING },
          bpm: { type: Type.NUMBER },
          camelotKey: { type: Type.STRING },
          musicalKey: { type: Type.STRING },
          genre: { type: Type.STRING },
          energy: { type: Type.INTEGER },
          confidence: { type: Type.INTEGER },
          heardLyrics: { type: Type.STRING },
          sonicClues: { type: Type.STRING },
          transitionNote: { type: Type.STRING },
        },
        required: ['offsetSec', 'artist', 'title', 'bpm', 'camelotKey', 'genre', 'energy'],
      },
    },
  },
  required: ['tracks'],
};

interface ModelAttempt {
  model: string;
  withSearch: boolean;
  thinkingLevel?: ThinkingLevel;
}

function isRetryableModelError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('overloaded') ||
    msg.includes('not_found') ||
    msg.includes('404') ||
    msg.includes('invalid_argument') ||
    msg.includes('not supported')
  );
}

async function generateWithFallback(
  ai: GoogleGenAI,
  prompt: string,
  useSearchGrounding: boolean
) {
  // Active Gemini models prioritized for lowest token cost & highest free-tier quota
  const attempts: ModelAttempt[] = useSearchGrounding
    ? [
        { model: 'gemini-3.1-flash-lite', withSearch: true, thinkingLevel: ThinkingLevel.MINIMAL },
        { model: 'gemini-4-hydrogen', withSearch: true, thinkingLevel: ThinkingLevel.LOW },
        { model: 'gemini-3.1-flash-lite', withSearch: false, thinkingLevel: ThinkingLevel.MINIMAL },
        { model: 'gemini-4-hydrogen', withSearch: false, thinkingLevel: ThinkingLevel.LOW },
      ]
    : [
        { model: 'gemini-3.1-flash-lite', withSearch: false, thinkingLevel: ThinkingLevel.MINIMAL },
        { model: 'gemini-4-hydrogen', withSearch: false, thinkingLevel: ThinkingLevel.LOW },
      ];

  let lastErr: unknown = null;
  let quotaErr: unknown = null;

  for (const attempt of attempts) {
    try {
      const baseConfig = attempt.withSearch
        ? {
            tools: [{ googleSearch: {} }],
          }
        : {
            responseMimeType: 'application/json',
            responseSchema: SESSION_SCHEMA,
          };

      const config = attempt.thinkingLevel
        ? {
            ...baseConfig,
            thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
          }
        : baseConfig;

      return await ai.models.generateContent({
        model: attempt.model,
        contents: prompt,
        config,
      });
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('429') || msg.includes('resource_exhausted') || msg.includes('quota')) {
        quotaErr = err;
      }
      if (!isRetryableModelError(err)) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }

  throw quotaErr || lastErr;
}

async function generateAudioWithFallback(
  ai: GoogleGenAI,
  mimeType: string,
  base64Audio: string,
  promptText: string,
  schema: Record<string, unknown>
) {
  const audioModels: Array<{
    model: string;
    thinkingLevel?: ThinkingLevel;
    useSchema: boolean;
  }> = [
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, useSchema: true },
    { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, useSchema: true },
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, useSchema: false },
    { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL, useSchema: false },
  ];

  let lastErr: unknown = null;
  let quotaErr: unknown = null;

  for (const candidate of audioModels) {
    try {
      const baseConfig = candidate.useSchema
        ? {
            responseMimeType: 'application/json',
            responseSchema: schema,
          }
        : {
            responseMimeType: 'application/json',
          };

      const config = candidate.thinkingLevel
        ? {
            ...baseConfig,
            thinkingConfig: { thinkingLevel: candidate.thinkingLevel },
          }
        : baseConfig;

      return await ai.models.generateContent({
        model: candidate.model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Audio,
              },
            },
            { text: promptText },
          ],
        },
        config,
      });
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('429') || msg.includes('resource_exhausted') || msg.includes('quota')) {
        quotaErr = err;
      }
      if (!isRetryableModelError(err)) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }

  throw quotaErr || lastErr || new Error('El motor de audio no devolvió resultados.');
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

function maybeMultipartAudio(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const contentType = req.headers['content-type'] || '';
  if (contentType.toLowerCase().includes('multipart/form-data')) {
    upload.single('audio')(req, res, next);
    return;
  }
  next();
}

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
      fingerprintProvider: getConfiguredFingerprintProvider(),
    });
  });

  app.post('/api/analyze-url', async (req, res) => {
    try {
      const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      const extraContext =
        typeof req.body?.extraContext === 'string' ? req.body.extraContext.trim() : '';

      const detected = detectSocialPlatform(rawUrl);
      if (!detected.valid) {
        return res.status(400).json({
          error:
            'Introduce un enlace válido de YouTube, SoundCloud, Mixcloud, Instagram, TikTok o 1001Tracklists.',
        });
      }

      // Layer 1: Direct ZERO-QUOTA metadata, YouTube chapters, Mixcloud API, SoundCloud hydration & description extraction
      const scraped = await fetchPublicPageMetadata(detected.normalizedUrl, detected.platform);
      const directParsed = scraped.structuredTracks ?? [];

      const hasDirectTracks = directParsed.length >= 2;
      const isSparseLongMixcloud =
        detected.platform === 'mixcloud' &&
        directParsed.length < 6 &&
        (!scraped.durationSec || scraped.durationSec >= 1200) &&
        Boolean(process.env.GEMINI_API_KEY?.trim());

      const buildDirectSession = (extraNote?: string): MixSession => {
        const tracks = hydrateParsedTracks(
          directParsed,
          scraped.genre || 'Club / DJ Set',
          128
        );
        const durationSec =
          scraped.durationSec ||
          (tracks[tracks.length - 1]?.timestampSec ?? 0) + 270;
        const avgBpm =
          tracks.length > 0
            ? Math.round(tracks.reduce((acc, t) => acc + t.bpm, 0) / tracks.length)
            : 128;
        const partialMixcloudHint =
          detected.platform === 'mixcloud' && tracks.length < 6
            ? ' Mixcloud solo publicó parcialmente estos temas en sus metadatos; para identificar la sesión entera al 100%, sube el MP3/WAV en "Subir audio directo".'
            : '';
        return {
          id: `mix-${Date.now()}`,
          title: scraped.title || 'Sesión DJ extraída del enlace',
          djName: scraped.author || detected.label,
          platform: detected.platform,
          sourceUrl: detected.normalizedUrl,
          durationSec,
          durationLabel: formatTimestamp(durationSec),
          avgBpm,
          dominantGenre: scraped.genre || 'Club / DJ Set',
          analyzedAt: new Date().toISOString(),
          summary:
            extraNote ||
            `Tracklist real extraída directamente de ${detected.label} (${tracks.length} temas · sin gastar cuota de IA).${partialMixcloudHint}`,
          tracks,
          sources: [{ title: scraped.title || detected.label, uri: detected.normalizedUrl }],
        };
      };

      // Fast-path: When a full tracklist was extracted directly from chapters/description/Mixcloud,
      // return it immediately at ZERO Gemini quota cost!
      if (hasDirectTracks && !isSparseLongMixcloud) {
        return res.json({ session: buildDirectSession() });
      }

      const prompt = [
        `Eres un archivista forense de 1001Tracklists, MixesDB, Beatport y Discogs, además de profesor de cabina DJ underground.`,
        `Analiza con MÁXIMA PRECISIÓN esta sesión de DJ: ${detected.normalizedUrl} (Plataforma: ${detected.label}).`,
        scraped.title ? `Título real detectado en la página: "${scraped.title}"` : '',
        scraped.author ? `Canal / DJ detectado: "${scraped.author}"` : '',
        scraped.externalTracklistUrl
          ? `Enlace directo de tracklist encontrado en la descripción: ${scraped.externalTracklistUrl}`
          : '',
        extraContext ? `Contexto adicional del usuario: ${extraContext}` : '',
        hasDirectTracks
          ? `Se han extraído parcialmente estos ${directParsed.length} temas REALES de los metadatos de ${detected.label}:\n${directParsed
              .map((t) => `${t.timestamp} ${t.artist} - ${t.title}`)
              .join('\n')}\nCONSERVA EXACTAMENTE estos temas verificados y busca en Google (1001Tracklists, MixesDB, TrackID.net, comentarios o descripción completa) el resto del tracklist REAL de esta sesión sin inventar títulos falsos. Enriquécelos con: Remix exacto si existe, BPM real preciso de Beatport/Discogs, clave Camelot exacta (1A-12B) + escala musical (ej. Am, Em, C#m, Gb), sello/año real, energía (1-10) y una guía práctica paso a paso en "transitionNote" explicando cómo mezclar cada tema.`
          : scraped.description
            ? `Descripción de la página:\n${scraped.description.slice(0, 2400)}\nBusca activamente en Google (1001Tracklists, TrackID.net, MixesDB, Beatport, Discogs, comentarios de YouTube y SoundCloud) el tracklist REAL y exacto de esta sesión. Prioriza títulos verificados y remixes exactos; nunca inventes títulos falsos: si un tema es un unreleased real del DJ, márcalo como "ID - Unreleased". Incluye minutos exactos, BPM real, clave Camelot 1A-12B, escala musical, sello/año y consejo práctico de mezcla.`
            : `Busca activamente en Google (1001Tracklists, MixesDB, TrackID.net, Beatport, Discogs, YouTube y SoundCloud) el título real de esta sesión, el DJ y el tracklist más exacto posible con minutos, remix exacto, BPM real, escala musical, clave Camelot, sello/año y nota técnica de mezcla.`,
        `Devuelve ÚNICAMENTE un objeto JSON válido con esta estructura exacta:`,
        `{"title":"...","djName":"...","dominantGenre":"...","durationSec":3600,"summary":"Resumen breve en español","tracks":[{"timestamp":"00:00","artist":"...","title":"...","label":"...","year":"...","bpm":132,"camelotKey":"8A","musicalKey":"Am","genre":"...","energy":8,"confidence":92,"transitionNote":"..."}]}`,
      ]
        .filter(Boolean)
        .join('\n');

      try {
        const ai = getGeminiClient();
        const response = await generateWithFallback(ai, prompt, true);
        const text = response.text;
        if (!text) {
          throw new Error('El motor de análisis no devolvió contenido.');
        }

        const parsed = extractJsonObject(text);
        const groundingChunks =
          response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
        const sources: GroundingSource[] = groundingChunks
          .map((chunk) => {
            const web = (chunk as { web?: { uri?: string; title?: string } }).web;
            if (!web?.uri) return null;
            return { title: web.title || web.uri, uri: web.uri };
          })
          .filter((item): item is GroundingSource => item !== null)
          .slice(0, 6);

        const session = normalizeSessionPayload(parsed, {
          platform: detected.platform,
          sourceUrl: detected.normalizedUrl,
          sources,
          durationSec: scraped.durationSec,
        });

        if (session.tracks.length >= directParsed.length && session.tracks.length > 0) {
          return res.json({ session });
        }
        if (hasDirectTracks) {
          return res.json({ session: buildDirectSession() });
        }
      } catch (aiErr) {
        if (hasDirectTracks) {
          return res.json({
            session: buildDirectSession(
              `Tracklist extraída directamente de ${detected.label} (${directParsed.length} temas publicados por la plataforma). Para detectar canciones adicionales sin etiqueta, sube el MP3/WAV en "Subir audio directo".`
            ),
          });
        }

        const friendly = formatFriendlyApiError(aiErr);
        console.error('Error in /api/analyze-url:', aiErr);
        if (friendly.status === 429 && !scraped.description) {
          return res.status(429).json({
            error: `Esta publicación de ${detected.label} no tiene tracklist escrito en su descripción y tu clave gratuita de Gemini está sin cuota. Truco 100% gratis: descarga/sube el archivo MP3/WAV en la pestaña "Subir audio directo" para identificar los temas con ACRCloud sin gastar cuota de Gemini.`,
          });
        }
        return res.status(friendly.status).json({ error: friendly.message });
      }

      return res.status(422).json({
        error:
          'No se pudieron identificar temas en ese enlace. Prueba con un enlace público de YouTube, SoundCloud o Mixcloud.',
      });
    } catch (err) {
      const friendly = formatFriendlyApiError(err);
      console.error('Error in /api/analyze-url:', err);
      return res.status(friendly.status).json({ error: friendly.message });
    }
  });

  /**
   * Stage A (Unlimited File Size Pipeline):
   * Analyzes a compact audio segment (<= 750 KB, proxy- & Vercel-safe) from a DJ set of ANY size.
   * Accepts both multipart/form-data ("audio") and JSON ("audioBase64") so proxy restrictions never block uploads.
   */
  app.post('/api/analyze-audio-chunk', maybeMultipartAudio, async (req, res) => {
    try {
      const file = req.file;
      const bodyBase64 =
        typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';

      if (!file && !bodyBase64) {
        return res.status(400).json({ error: 'Falta el fragmento de audio a analizar.' });
      }

      const windowStartSec = Math.max(0, Math.round(Number(req.body?.windowStartSec) || 0));
      const windowEndSec = Math.max(
        windowStartSec + 1,
        Math.round(Number(req.body?.windowEndSec) || windowStartSec + 30)
      );
      const totalDurationSec = Math.max(
        windowEndSec,
        Math.round(Number(req.body?.totalDurationSec) || windowEndSec)
      );
      const chunkIndex = Math.max(0, Math.round(Number(req.body?.chunkIndex) || 0));
      const totalChunks = Math.max(1, Math.round(Number(req.body?.totalChunks) || 1));
      const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : 'DJ Set';
      const extraContext =
        typeof req.body?.extraContext === 'string' ? req.body.extraContext.trim() : '';
      const detectedBpmNum = Number(req.body?.detectedBpm);
      const detectedBpm =
        Number.isFinite(detectedBpmNum) && detectedBpmNum >= 70 && detectedBpmNum <= 200
          ? Math.round(detectedBpmNum * 10) / 10
          : null;

      const rawMime = file
        ? file.mimetype
        : typeof req.body?.mimeType === 'string'
          ? req.body.mimeType
          : '';
      const mimeType = normalizeAudioMimeType(rawMime, file?.originalname || fileName);
      const audioBuffer = file ? file.buffer : Buffer.from(bodyBase64, 'base64');

      // PRIORITY #1: Real Shazam-grade acoustic fingerprinting (ACRCloud / AudD) when configured.
      // Uses dual-offset probing (start + mid-window) and returns exact verified track identity with zero LLM hallucination.
      const fpResult = await identifyAudioFingerprintDetailed(
        audioBuffer,
        file?.originalname || fileName,
        mimeType
      );
      if (fpResult.match) {
        const fpMatch = fpResult.match;
        const providerTag = fpMatch.provider === 'acrcloud' ? 'ACRCloud' : 'AudD';
        const verifiedTrack: ChunkTrackCandidate = {
          timestampSec: windowStartSec,
          timestamp: formatTimestamp(windowStartSec),
          artist: fpMatch.artist,
          title: fpMatch.title,
          label: fpMatch.label,
          year: fpMatch.year,
          bpm: detectedBpm ?? 128,
          camelotKey: '8A',
          musicalKey: 'Am',
          genre: fpMatch.genre || 'Electronic',
          energy: 8,
          confidence: fpMatch.confidence,
          fingerprintProvider: fpMatch.provider,
          directSpotifyUrl: fpMatch.spotifyUrl,
          directYoutubeUrl: fpMatch.youtubeUrl,
          directAppleMusicUrl: fpMatch.appleMusicUrl,
          transitionNote: `Identificado por huella acústica real (${providerTag}).`,
        };
        return res.json({
          tracks: [verifiedTrack],
          provider: fpMatch.provider,
          fingerprintProvider: fpResult.provider,
          fingerprintStatusCode: fpResult.statusCode,
        });
      }

      // ZERO-GEMINI-COST FAST PATH:
      // When ACRCloud or AudD is configured, NEVER burn 15-35 Gemini Audio API calls on unmatched
      // transitions/intros (which would exhaust free Gemini quota on a single uploaded DJ set!).
      if (fpResult.provider) {
        return res.json({
          tracks: [],
          fingerprintProvider: fpResult.provider,
          fingerprintStatusCode: fpResult.statusCode,
          fingerprintDiagnostic: fpResult.diagnostic,
        });
      }

      // FALLBACK (only when no acoustic fingerprint provider is configured): Gemini audio listening
      const ai = getGeminiClient();
      const base64Audio = file ? file.buffer.toString('base64') : bodyBase64;

      const promptText = [
        `Eres un analista de audio de sesiones DJ escuchando el tramo ${chunkIndex + 1}/${totalChunks} (${formatTimestamp(windowStartSec)} – ${formatTimestamp(windowEndSec)} de ${formatTimestamp(totalDurationSec)}) del archivo "${fileName}".`,
        extraContext ? `Pista del usuario (DJ / club / estilo): "${extraContext}".` : '',
        detectedBpm
          ? `BPM físico medido en este tramo por detector de transitorios: ~${detectedBpm} BPM (úsalo como referencia real, comprobando si es mitad/doble tiempo).`
          : '',
        `REGLA CRÍTICA ANTI-ALUCINACIÓN (OBLIGATORIA):`,
        `1. PROHIBIDO INVENTAR O ADIVINAR nombres de canciones famosas si no estás seguro al >= 85% por vocales, letra o melodía inconfundible. Prefiere SIEMPRE marcar un tema instrumental dudoso como ID honesto antes que poner un título falso.`,
        `2. En "heardLyrics", transcribe TEXTUALMENTE cualquier frase vocal, estribillo o sample hablado real que escuches (si no hay voces claras, déjalo vacío). Esas letras exactas se buscarán en Google en la siguiente fase.`,
        `3. En "sonicClues", describe con precisión técnica lo que realmente suena (ej. "kick 4x4 tech-house, bajo rodante, hi-hat abierto, sin vocales").`,
        `4. Solo pon un Artista y Título reales si los reconoces con >= 85% de certeza real. Si es un tema instrumental de club sin huella acústica ni vocal identificable, responde EXACTAMENTE con: artist: "ID (Sin huella acústica)", title: "Tramo instrumental · [breve descripción sonora real]", confidence: 45.`,
        `5. Si durante este tramo ocurre una mezcla clara donde entra un segundo tema distinto, devuelve ambos con su "offsetSec" (0 a ${windowEndSec - windowStartSec}).`,
        `6. Estima BPM real, clave Camelot (1A-12B), escala musical (ej. Am, F#m), género, energía (1-10) y nota técnica de mezcla en español.`,
      ]
        .filter(Boolean)
        .join('\n');

      const response = await generateAudioWithFallback(
        ai,
        mimeType,
        base64Audio,
        promptText,
        CHUNK_TRACKS_SCHEMA
      );

      const rawText = response.text;
      if (!rawText) {
        return res.json({ tracks: [] });
      }

      const parsed = extractJsonObject(rawText) as {
        tracks?: Array<{
          offsetSec?: number;
          artist?: string;
          title?: string;
          remix?: string;
          label?: string;
          year?: string;
          bpm?: number;
          camelotKey?: string;
          musicalKey?: string;
          genre?: string;
          energy?: number;
          confidence?: number;
          heardLyrics?: string;
          sonicClues?: string;
          transitionNote?: string;
        }>;
      };

      const windowLen = windowEndSec - windowStartSec;
      const tracks: ChunkTrackCandidate[] = (parsed.tracks ?? []).map((t) => {
        const relOffset = Math.max(0, Math.min(windowLen, Math.round(Number(t.offsetSec) || 0)));
        const absSec = windowStartSec + relOffset;
        const rawBpm = Number(t.bpm);
        const bpm =
          Number.isFinite(rawBpm) && rawBpm >= 60 && rawBpm <= 210
            ? Math.round(rawBpm * 10) / 10
            : detectedBpm ?? 128;
        const camelotRaw = String(t.camelotKey || '8A').trim().toUpperCase();
        const camelotKey = /^(1[0-2]|[1-9])[AB]$/.test(camelotRaw) ? camelotRaw : '8A';
        const scale = camelotToMusicalScale(camelotKey, t.musicalKey);

        return {
          timestampSec: absSec,
          timestamp: formatTimestamp(absSec),
          artist: String(t.artist || 'Artista ID').trim(),
          title: String(t.title || 'ID Track').trim(),
          remix: t.remix ? String(t.remix).trim() : undefined,
          label: t.label ? String(t.label).trim() : undefined,
          year: t.year ? String(t.year).trim() : undefined,
          bpm,
          camelotKey,
          musicalKey: t.musicalKey ? String(t.musicalKey).trim() : scale.shortKey,
          genre: String(t.genre || 'Electronic').trim(),
          energy: Math.max(1, Math.min(10, Math.round(Number(t.energy) || 7))),
          confidence: Math.max(40, Math.min(100, Math.round(Number(t.confidence) || 75))),
          heardLyrics: t.heardLyrics ? String(t.heardLyrics).trim() : undefined,
          sonicClues: t.sonicClues ? String(t.sonicClues).trim() : undefined,
          transitionNote: t.transitionNote ? String(t.transitionNote).trim() : undefined,
        };
      });

      return res.json({
        tracks,
        fingerprintProvider: fpResult.provider,
        fingerprintStatusCode: fpResult.statusCode,
        fingerprintDiagnostic: fpResult.diagnostic,
      });
    } catch (err) {
      const friendly = formatFriendlyApiError(err);
      console.error('Error in /api/analyze-audio-chunk:', err);
      return res.status(friendly.status).json({ error: friendly.message });
    }
  });

  /**
   * Stage B (Precision Track Verification):
   * Cross-checks merged chunk candidates + transcribed lyrics + filename + DJ context
   * using Google Search Grounding (Beatport, Discogs, 1001Tracklists, Genius, SoundCloud)
   * to dramatically improve track identification accuracy.
   */
  app.post('/api/verify-tracks', async (req, res) => {
    try {
      const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : 'Sesión DJ';
      const extraContext =
        typeof req.body?.extraContext === 'string' ? req.body.extraContext.trim() : '';
      const totalDurationSec = Math.max(1, Math.round(Number(req.body?.totalDurationSec) || 0));
      const candidates = Array.isArray(req.body?.candidates)
        ? (req.body.candidates as ChunkTrackCandidate[])
        : [];

      if (candidates.length === 0) {
        return res.status(400).json({ error: 'No hay candidatos de temas para verificar.' });
      }

      const fallbackSession = normalizeSessionPayload(
        {
          title: fileName.replace(/\.[^/.]+$/, '') || 'Sesión DJ Analizada',
          djName: extraContext || 'DJ Set Local',
          dominantGenre: candidates[0]?.genre || 'Electronic',
          durationSec: totalDurationSec,
          summary: `Tracklist extraída por tramos de audio (${candidates.length} temas detectados).`,
          tracks: candidates,
        },
        {
          platform: 'upload',
          uploadedFileName: fileName,
          durationSec: totalDurationSec,
        }
      );

      const fingerprintedCount = candidates.filter((c) => Boolean(c.fingerprintProvider)).length;
      const unverifiedWithLyrics = candidates.filter(
        (c) => !c.fingerprintProvider && Boolean(c.heardLyrics)
      ).length;

      // ZERO-GEMINI-COST FAST PATH:
      // If tracks are already verified by ACRCloud/AudD and there are no unverified vocal lyrics to search,
      // return the verified tracklist immediately without spending any Gemini API quota!
      if (fingerprintedCount > 0 && unverifiedWithLyrics === 0) {
        return res.json({
          session: {
            ...fallbackSession,
            summary: `Tracklist verificada por huella acústica real (${fingerprintedCount} temas confirmados · 0 cuota de Gemini usada).`,
          },
        });
      }

      try {
        const ai = getGeminiClient();
        const candidateLines = candidates
          .map(
            (c, i) =>
              `${i + 1}. [${c.timestamp}] ${c.fingerprintProvider ? `[VERIFICADO POR HUELLA ACÚSTICA ${c.fingerprintProvider.toUpperCase()}] ` : ''}Candidato: "${c.artist} - ${c.title}${c.remix ? ` (${c.remix})` : ''}" | BPM: ${c.bpm} | Clave: ${c.camelotKey} | Confianza: ${c.confidence}%${c.heardLyrics ? ` | Letras escuchadas: "${c.heardLyrics}"` : ''}${c.sonicClues ? ` | Pistas sonoras: "${c.sonicClues}"` : ''}`
          )
          .join('\n');

        const verifyPrompt = [
          `Eres un verificador experto de tracklists de 1001Tracklists, Beatport, Discogs, Genius y Traxsource.`,
          `Hemos analizado por tramos de audio una sesión DJ llamada "${fileName}" (duración ${formatTimestamp(totalDurationSec)}).`,
          extraContext ? `Contexto aportado por el DJ: "${extraContext}".` : '',
          `Estos son los temas y letras/pistas escuchadas en cada tramo:`,
          candidateLines,
          `TAREA DE VERIFICACIÓN SIN ALUCINACIONES:`,
          `1. Para cualquier tema marcado como [VERIFICADO POR HUELLA ACÚSTICA]: CONSERVA EXACTAMENTE su Artista y Título reales SIN cambiarlos ni reemplazarlos. Solo busca en Beatport/Discogs su BPM exacto, clave Camelot (1A-12B), escala musical, sello/año y añade una guía clara de mezcla en "transitionNote".`,
          `2. Para temas NO verificados por huella que SÍ tienen "Letras escuchadas": usa Google Search para identificar la canción real exacta por esa letra.`,
          `3. PROHIBIDO INVENTAR títulos para tramos marcados como "ID (Sin huella acústica)" que no tienen letras verificables en Google: mantenlos honestamente como "ID (Sin huella acústica)" con su descripción sonora real, BPM, clave y nota de mezcla.`,
          `4. Fusiona duplicados SOLO si dos tramos consecutivos son claramente el mismo tema real identificado (conservando el timestamp más temprano). NO borres ni colapses tramos instrumentales distintos separados en el tiempo.`,
          `5. Conserva el orden cronológico y los timestamps reales.`,
          `Devuelve ÚNICAMENTE un objeto JSON válido con esta estructura exacta:`,
          `{"title":"...","djName":"...","dominantGenre":"...","durationSec":${totalDurationSec},"summary":"Resumen breve en español indicando cuántos temas se verificaron con precisión","tracks":[{"timestamp":"00:00","artist":"...","title":"...","label":"...","year":"...","bpm":132,"camelotKey":"8A","musicalKey":"Am","genre":"...","energy":8,"confidence":94,"transitionNote":"..."}]}`,
        ]
          .filter(Boolean)
          .join('\n');

        const response = await generateWithFallback(ai, verifyPrompt, true);
        const text = response.text;
        if (!text) {
          return res.json({ session: fallbackSession });
        }

        const parsed = extractJsonObject(text);
        const groundingChunks =
          response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
        const sources: GroundingSource[] = groundingChunks
          .map((chunk) => {
            const web = (chunk as { web?: { uri?: string; title?: string } }).web;
            if (!web?.uri) return null;
            return { title: web.title || web.uri, uri: web.uri };
          })
          .filter((item): item is GroundingSource => item !== null)
          .slice(0, 6);

        // Lock verified artist, title, links & metadata from fingerprinted Stage A candidates
        // so Stage B enrichment can NEVER drop or overwrite a real Shazam/ACRCloud match.
        if (fingerprintedCount > 0) {
          const parsedTracks: RawTrackPayload[] = Array.isArray(parsed.tracks)
            ? (parsed.tracks as RawTrackPayload[])
            : [];
          const matchedCandidateSet = new Set<number>();

          for (const raw of parsedTracks) {
            const rawSec =
              typeof raw.timestampSec === 'number'
                ? raw.timestampSec
                : parseTimestampToSeconds(String(raw.timestamp || '00:00'));
            const matchedIdx = candidates.findIndex(
              (c, idx) =>
                Boolean(c.fingerprintProvider) &&
                !matchedCandidateSet.has(idx) &&
                (Math.abs(c.timestampSec - rawSec) <= 35 ||
                  (raw.title &&
                    c.title.toLowerCase().includes(String(raw.title).toLowerCase().slice(0, 12))))
            );
            if (matchedIdx !== -1) {
              matchedCandidateSet.add(matchedIdx);
              const matchedCand = candidates[matchedIdx];
              raw.artist = matchedCand.artist;
              raw.title = matchedCand.title;
              raw.label = raw.label || matchedCand.label;
              raw.year = raw.year || matchedCand.year;
              raw.confidence = Math.max(Number(raw.confidence) || 0, matchedCand.confidence);
              raw.directSpotifyUrl = matchedCand.directSpotifyUrl;
              raw.directYoutubeUrl = matchedCand.directYoutubeUrl;
              raw.directAppleMusicUrl = matchedCand.directAppleMusicUrl;
              raw.fingerprintProvider = matchedCand.fingerprintProvider;
            }
          }

          // Re-insert any fingerprinted candidate that Gemini omitted
          candidates.forEach((cand, idx) => {
            if (cand.fingerprintProvider && !matchedCandidateSet.has(idx)) {
              parsedTracks.push({
                timestamp: cand.timestamp,
                timestampSec: cand.timestampSec,
                artist: cand.artist,
                title: cand.title,
                label: cand.label,
                year: cand.year,
                bpm: cand.bpm,
                camelotKey: cand.camelotKey,
                musicalKey: cand.musicalKey,
                genre: cand.genre,
                energy: cand.energy,
                confidence: cand.confidence,
                directSpotifyUrl: cand.directSpotifyUrl,
                directYoutubeUrl: cand.directYoutubeUrl,
                directAppleMusicUrl: cand.directAppleMusicUrl,
                fingerprintProvider: cand.fingerprintProvider,
                transitionNote: cand.transitionNote,
              });
            }
          });

          parsedTracks.sort((a, b) => {
            const aSec =
              typeof a.timestampSec === 'number'
                ? a.timestampSec
                : parseTimestampToSeconds(String(a.timestamp || '00:00'));
            const bSec =
              typeof b.timestampSec === 'number'
                ? b.timestampSec
                : parseTimestampToSeconds(String(b.timestamp || '00:00'));
            return aSec - bSec;
          });
          parsed.tracks = parsedTracks;
        }

        const verifiedSession = normalizeSessionPayload(parsed, {
          platform: 'upload',
          uploadedFileName: fileName,
          durationSec: totalDurationSec,
          sources,
        });

        if (verifiedSession.tracks.length > 0) {
          return res.json({ session: verifiedSession });
        }

        return res.json({ session: fallbackSession });
      } catch (verifyErr) {
        // Never discard Stage A audio recognition if Stage B web verification hits quota
        console.warn('Stage B track verification skipped:', verifyErr);
        return res.json({ session: fallbackSession });
      }
    } catch (err) {
      const friendly = formatFriendlyApiError(err);
      console.error('Error in /api/verify-tracks:', err);
      return res.status(friendly.status).json({ error: friendly.message });
    }
  });

  // Backward-compatible single-request audio analysis route
  app.post('/api/analyze-audio', upload.single('audio'), async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        return res
          .status(400)
          .json({ error: 'Adjunta un archivo de audio (MP3, WAV, M4A, OGG o FLAC).' });
      }

      const allowedMime =
        file.mimetype.startsWith('audio/') || file.mimetype === 'application/octet-stream';
      if (!allowedMime) {
        return res
          .status(400)
          .json({ error: 'El archivo subido no parece ser un formato de audio válido.' });
      }

      const ai = getGeminiClient();
      const mimeType =
        file.mimetype === 'application/octet-stream' ? 'audio/mpeg' : file.mimetype;
      const base64Audio = file.buffer.toString('base64');
      const durationHintSec = Number(req.body?.durationSec) || 0;

      const response = await generateAudioWithFallback(
        ai,
        mimeType,
        base64Audio,
        [
          `Escucha cuidadosamente este archivo de audio de sesión DJ ("${file.originalname}", duración aproximada ${durationHintSec > 0 ? formatTimestamp(durationHintSec) : 'desconocida'}).`,
          `Desglosa la sesión en sus tracks o secciones musicales detectables: identifica temas conocidos si los reconoces por melodía, vocales o groove; cuando sea un instrumental o unreleased ID, descríbelo con precisión de DJ y estima su BPM real, tonalidad Camelot (1A-12B), nivel de energía (1-10), género y nota técnica de transición.`,
          `Responde estrictamente con el esquema JSON solicitado en español.`,
        ].join('\n'),
        SESSION_SCHEMA
      );

      if (!response?.text) {
        throw new Error('El motor de audio no devolvió resultados.');
      }

      const parsed = JSON.parse(response.text) as Record<string, unknown>;
      const session = normalizeSessionPayload(parsed, {
        platform: 'upload',
        uploadedFileName: file.originalname,
        durationSec: durationHintSec > 0 ? Math.round(durationHintSec) : undefined,
      });

      return res.json({ session });
    } catch (err) {
      const friendly = formatFriendlyApiError(err);
      console.error('Error in /api/analyze-audio:', err);
      return res.status(friendly.status).json({ error: friendly.message });
    }
  });

  app.post('/api/tutorial-voice', async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const style =
        typeof req.body?.style === 'string' && req.body.style.trim()
          ? req.body.style.trim()
          : 'Energetic Spanish FM electronic music radio DJ host, warm, charismatic, exciting club broadcast tone, clear Spanish pronunciation';
      const voiceName =
        typeof req.body?.voiceName === 'string' &&
        ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'].includes(req.body.voiceName)
          ? req.body.voiceName
          : 'Fenrir';

      if (!text || text.length > 4000) {
        return res.status(400).json({ error: 'Texto de locución inválido (1-4000 caracteres).' });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(500).json({ error: 'Falta GEMINI_API_KEY en el servidor.' });
      }
      const ai = new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
      const ttsAttempts: { model: string; withMetadata: boolean }[] = [
        { model: 'gemini-3.8-flash-lite-tts', withMetadata: true },
        { model: 'gemini-3.8-flash-tts', withMetadata: true },
        { model: 'gemini-3.8-flash-lite-tts', withMetadata: false },
        { model: 'gemini-3.8-flash-tts', withMetadata: false },
      ];
      let lastErr: unknown = null;

      for (const attempt of ttsAttempts) {
        try {
          const part: Record<string, unknown> = attempt.withMetadata
            ? { text, speechMetadata: { style } }
            : { text: `Habla con voz de locutor profesional de radio de música electrónica en español, con energía y claridad: ${text}` };

          const response = await ai.models.generateContent({
            model: attempt.model,
            contents: [
              {
                role: 'user',
                parts: [part],
              },
            ] as Parameters<typeof ai.models.generateContent>[0]['contents'],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
            },
          });

          const base64Audio =
            response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
          if (base64Audio) {
            const rawBuf = Buffer.from(base64Audio, 'base64');
            const mime = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.mimeType || '';
            let wavBuffer = rawBuf;
            // If raw PCM (no RIFF header), wrap with 24kHz 16-bit mono WAV header
            if (rawBuf.length > 4 && rawBuf.toString('ascii', 0, 4) !== 'RIFF') {
              const rateMatch = mime.match(/rate=(\d+)/i);
              const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
              const header = Buffer.alloc(44);
              header.write('RIFF', 0);
              header.writeUInt32LE(36 + rawBuf.length, 4);
              header.write('WAVE', 8);
              header.write('fmt ', 12);
              header.writeUInt32LE(16, 16);
              header.writeUInt16LE(1, 20);
              header.writeUInt16LE(1, 22);
              header.writeUInt32LE(sampleRate, 24);
              header.writeUInt32LE(sampleRate * 2, 28);
              header.writeUInt16LE(2, 32);
              header.writeUInt16LE(16, 34);
              header.write('data', 36);
              header.writeUInt32LE(rawBuf.length, 40);
              wavBuffer = Buffer.concat([header, rawBuf]);
            }
            res.setHeader('Content-Type', 'audio/wav');
            res.setHeader('Cache-Control', 'public, max-age=3600');
            return res.send(wavBuffer);
          }
        } catch (err) {
          console.error(`TTS attempt failed (${attempt.model}, meta=${attempt.withMetadata}):`, err instanceof Error ? err.message : err);
          lastErr = err;
        }
      }

      const friendly = formatFriendlyApiError(lastErr || new Error('No se pudo generar la locución.'));
      return res.status(friendly.status).json({ error: friendly.message, detail: lastErr instanceof Error ? lastErr.message.slice(0, 200) : undefined });
    } catch (err) {
      const friendly = formatFriendlyApiError(err);
      return res.status(friendly.status).json({ error: friendly.message });
    }
  });

  // Guarantee /api/* never falls through to Vite SPA HTML (<!doctype html>)
  app.use('/api', (req, res) => {
    res.status(404).json({
      error: `Ruta API no encontrada (${req.method} ${req.originalUrl}).`,
    });
  });

  // Always return JSON for multer / body-parser errors (never raw HTML)
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (!err) {
        next();
        return;
      }
      if (err instanceof multer.MulterError) {
        res.status(413).json({
          error:
            'El fragmento de audio superó el límite permitido por el servidor. Inténtalo de nuevo.',
        });
        return;
      }
      const friendly = formatFriendlyApiError(err);
      res.status(friendly.status).json({ error: friendly.message });
    }
  );

  return app;
}
