import type { TrackItem } from '../types/dj.ts';
import { buildPlatformLinks, formatTimestamp, parseTimestampToSeconds } from './djMath.ts';

export interface ParsedLineTrack {
  timestamp: string;
  timestampSec: number;
  artist: string;
  title: string;
}

const TIMESTAMP_LINE_REGEX =
  /^\s*(?:\[|\()?(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:\]|\))?\s*(?:[-–—|•:]\s*|\s+)(.+?)\s*$/;

const TRAILING_TIMESTAMP_REGEX =
  /^\s*(?:\d+[.)]\s+)?(.+?)\s+(?:\[|\()?(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:\]|\))?\s*$/;

function cleanTitleSegment(raw: string): string {
  return raw
    .replace(/^[-–—|•:\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitArtistTitle(raw: string): { artist: string; title: string } {
  const cleaned = cleanTitleSegment(raw);
  const separators = [' - ', ' – ', ' — ', ' // ', ' : '];
  for (const sep of separators) {
    const idx = cleaned.indexOf(sep);
    if (idx > 0 && idx < cleaned.length - sep.length) {
      const artist = cleaned.slice(0, idx).trim();
      const title = cleaned.slice(idx + sep.length).trim();
      if (artist.length >= 1 && title.length >= 1) {
        return { artist, title };
      }
    }
  }
  return { artist: 'ID / Selector', title: cleaned };
}

/**
 * Extracts real DJ set tracklists from YouTube descriptions, pinned comments,
 * SoundCloud/Mixcloud descriptions, or pasted timestamp lists.
 */
export function parseTracklistFromText(text: string): ParsedLineTrack[] {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  const found: ParsedLineTrack[] = [];
  const seenKeys = new Set<string>();

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length < 6) continue;

    let tsStr = '';
    let rest = '';

    const leading = trimmed.match(TIMESTAMP_LINE_REGEX);
    if (leading) {
      const hrs = leading[1] ? `${leading[1].padStart(2, '0')}:` : '';
      tsStr = `${hrs}${leading[2].padStart(2, '0')}:${leading[3]}`;
      rest = leading[4];
    } else {
      const trailing = trimmed.match(TRAILING_TIMESTAMP_REGEX);
      if (trailing) {
        const hrs = trailing[2] ? `${trailing[2].padStart(2, '0')}:` : '';
        tsStr = `${hrs}${trailing[3].padStart(2, '0')}:${trailing[4]}`;
        rest = trailing[1];
      }
    }

    if (!tsStr || !rest) continue;

    // Skip non-track metadata lines like "00:00 Intro / Subscribe"
    const lowerRest = rest.toLowerCase();
    if (
      lowerRest.includes('http://') ||
      lowerRest.includes('https://') ||
      lowerRest === 'intro' ||
      lowerRest === 'outro'
    ) {
      continue;
    }

    const timestampSec = parseTimestampToSeconds(tsStr);
    const { artist, title } = splitArtistTitle(rest);
    if (!title || title.length < 2) continue;

    const dedupeKey = `${timestampSec}:${artist.toLowerCase()}:${title.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    found.push({
      timestamp: formatTimestamp(timestampSec),
      timestampSec,
      artist,
      title,
    });
  }

  if (found.length >= 2) {
    return found.sort((a, b) => a.timestampSec - b.timestampSec);
  }

  // Fallback for Mixcloud/SoundCloud descriptions with numbered or "Artist - Title" lines without timestamps
  const numberedRegex = /^\s*(?:\d{1,2}[.)\-]\s+|[-•*]\s+)?(.+?)\s+(?:-|–|—)\s+(.+?)\s*$/;
  const untimed: Array<{ artist: string; title: string }> = [];
  const seenUntimed = new Set<string>();

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length < 6 || trimmed.length > 140) continue;
    const lower = trimmed.toLowerCase();
    if (
      lower.includes('http://') ||
      lower.includes('https://') ||
      lower.startsWith('follow ') ||
      lower.startsWith('sigue ') ||
      lower.startsWith('instagram') ||
      lower.startsWith('facebook') ||
      lower.startsWith('twitter') ||
      lower.startsWith('booking') ||
      lower.startsWith('contact') ||
      lower.startsWith('tracklist')
    ) {
      continue;
    }

    const m = trimmed.match(numberedRegex);
    if (!m) continue;
    const artist = cleanTitleSegment(m[1]);
    const title = cleanTitleSegment(m[2]);
    if (artist.length < 2 || title.length < 2 || artist.split(' ').length > 6) continue;

    const key = `${artist.toLowerCase()}:${title.toLowerCase()}`;
    if (seenUntimed.has(key)) continue;
    seenUntimed.add(key);
    untimed.push({ artist, title });
  }

  if (untimed.length >= 3) {
    return untimed.map((item, idx) => {
      const sec = idx * 210;
      return {
        timestamp: formatTimestamp(sec),
        timestampSec: sec,
        artist: item.artist,
        title: item.title,
      };
    });
  }

  return found.sort((a, b) => a.timestampSec - b.timestampSec);
}

/**
 * Merges tracklists from multiple sources (e.g. Mixcloud API sections + description + JSON-LD)
 * keeping the richest full set without dropping tracks when one source is only partial.
 */
export function mergeParsedTracklists(lists: ParsedLineTrack[][]): ParsedLineTrack[] {
  const nonEmpty = lists.filter((l) => l.length > 0).sort((a, b) => b.length - a.length);
  if (nonEmpty.length === 0) return [];

  const merged: ParsedLineTrack[] = [];
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

  for (const list of nonEmpty) {
    for (const item of list) {
      const itemKey = `${norm(item.artist)}:${norm(item.title)}`;
      const duplicate = merged.some((existing) => {
        const exKey = `${norm(existing.artist)}:${norm(existing.title)}`;
        if (exKey === itemKey) return true;
        if (
          norm(existing.title).length >= 5 &&
          norm(item.title).length >= 5 &&
          (norm(existing.title).includes(norm(item.title)) ||
            norm(item.title).includes(norm(existing.title)))
        ) {
          return true;
        }
        return false;
      });
      if (!duplicate) {
        merged.push(item);
      }
    }
  }

  return merged.sort((a, b) => a.timestampSec - b.timestampSec);
}

/**
 * Extracts official structured chapters embedded in YouTube HTML (`chapterRenderer`),
 * catching sets whose chapters aren't cleanly formatted in shortDescription.
 */
export function extractYouTubeChaptersFromHtml(html: string): ParsedLineTrack[] {
  if (!html) return [];
  const found: ParsedLineTrack[] = [];
  const seen = new Set<string>();

  const chapterRegex =
    /"chapterRenderer":\{"title":\{"simpleText":"((?:\\.|[^"\\])+)"\}[^}]*?"timeRangeStartMillis":(\d+)/g;

  let match: RegExpExecArray | null;
  while ((match = chapterRegex.exec(html)) !== null) {
    let rawTitle = match[1];
    try {
      rawTitle = JSON.parse(`"${rawTitle}"`) as string;
    } catch {
      // keep raw string
    }
    const startSec = Math.floor(parseInt(match[2], 10) / 1000);
    if (!Number.isFinite(startSec) || startSec < 0) continue;

    const lower = rawTitle.trim().toLowerCase();
    if (!rawTitle.trim() || lower === 'intro' || lower === 'outro') continue;

    const { artist, title } = splitArtistTitle(rawTitle);
    const key = `${startSec}:${artist.toLowerCase()}:${title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    found.push({
      timestamp: formatTimestamp(startSec),
      timestampSec: startSec,
      artist,
      title,
    });
  }

  return found.sort((a, b) => a.timestampSec - b.timestampSec);
}

/**
 * Extracts tracklists embedded in Schema.org JSON-LD blocks (e.g. 1001Tracklists, Mixcloud, SoundCloud).
 */
export function extractJsonLdTracksFromHtml(html: string): ParsedLineTrack[] {
  if (!html) return [];
  const found: ParsedLineTrack[] = [];
  const scriptRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;

  while ((match = scriptRegex.exec(html)) !== null) {
    try {
      const data = JSON.parse(match[1].trim()) as Record<string, unknown>;
      const rawList = Array.isArray(data.track)
        ? data.track
        : Array.isArray(data.itemListElement)
          ? data.itemListElement
          : [];

      rawList.forEach((entry, idx) => {
        if (!entry || typeof entry !== 'object') return;
        const obj = entry as Record<string, unknown>;
        const item = (obj.item && typeof obj.item === 'object'
          ? obj.item
          : obj) as Record<string, unknown>;
        const rawName = typeof item.name === 'string' ? item.name.trim() : '';
        if (!rawName || rawName.length < 3) return;

        const byArtist = item.byArtist as { name?: string } | undefined;
        let artist = typeof byArtist?.name === 'string' ? byArtist.name.trim() : '';
        let title = rawName;
        if (!artist) {
          const split = splitArtistTitle(rawName);
          artist = split.artist;
          title = split.title;
        }
        const startOffset =
          typeof item.startOffset === 'number'
            ? item.startOffset
            : idx * 240;

        found.push({
          timestamp: formatTimestamp(startOffset),
          timestampSec: startOffset,
          artist,
          title,
        });
      });
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  return found;
}

/**
 * Converts parsed timestamp lines into full TrackItem objects with sensible DJ defaults
 * when AI enrichment is unavailable or quota-limited.
 */
export function hydrateParsedTracks(
  parsed: ParsedLineTrack[],
  defaultGenre = 'Electronic / Club',
  defaultBpm = 128
): TrackItem[] {
  const camelotCycle = ['8A', '9A', '10A', '10B', '11A', '9B', '7A', '6A'];
  const bpmOffsets = [0, 1, -1, 2, 0, -2, 1, 2];
  return parsed.map((item, idx) => ({
    id: `ext-${Date.now()}-${idx + 1}`,
    position: idx + 1,
    timestamp: item.timestamp,
    timestampSec: item.timestampSec,
    artist: item.artist,
    title: item.title,
    bpm: Math.max(85, Math.min(165, defaultBpm + bpmOffsets[idx % bpmOffsets.length])),
    camelotKey: camelotCycle[idx % camelotCycle.length],
    genre: defaultGenre,
    energy: Math.min(10, Math.max(5, 6 + Math.round(Math.sin(idx * 0.7) * 2 + 1))),
    confidence: 95,
    transitionNote: 'Extraído directamente de los capítulos/descripción de la sesión.',
    links: buildPlatformLinks(item.artist, item.title),
  }));
}

/**
 * Formats upstream Gemini API errors (including raw JSON 429 RESOURCE_EXHAUSTED payloads)
 * into clean, actionable Spanish error messages.
 */
export function formatFriendlyApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();

  if (
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('exceeded your current quota') ||
    lower.includes('rate-limit')
  ) {
    return {
      status: 429,
      message:
        'Se ha alcanzado el límite de cuota gratuita de la API de Gemini. Espera unos segundos o configura una clave con facturación en Settings > Secrets. También puedes usar enlaces de YouTube con capítulos en la descripción (se extraen sin gastar cuota).',
    };
  }

  if (
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('403') ||
    lower.includes('falta la clave')
  ) {
    return {
      status: 403,
      message:
        'La clave GEMINI_API_KEY no es válida o no está configurada. Revisa tu clave en el panel Settings > Secrets.',
    };
  }

  if (lower.includes('404') || lower.includes('not_found')) {
    return {
      status: 502,
      message: 'El modelo de análisis no está disponible temporalmente. Inténtalo de nuevo en unos segundos.',
    };
  }

  // Strip raw JSON blobs if any leaked through
  if (raw.trim().startsWith('{') && raw.includes('"error"')) {
    return {
      status: 502,
      message: 'Error temporal al consultar el motor de análisis. Inténtalo de nuevo en unos instantes.',
    };
  }

  return {
    status: 500,
    message: raw || 'Error inesperado al analizar la sesión.',
  };
}
