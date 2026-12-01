import type { PlatformLinks, SocialPlatform, TrackItem } from '../types/dj';

export interface CamelotKeyParsed {
  number: number; // 1..12
  letter: 'A' | 'B';
}

export type HarmonicRelation =
  | 'perfect' // Same key (e.g. 8A -> 8A)
  | 'adjacent' // ±1 same letter (e.g. 8A -> 7A or 9A)
  | 'relative' // Same number opposite letter (e.g. 8A -> 8B)
  | 'energy' // +2 same letter (energy boost)
  | 'clash';

export interface HarmonicMatchResult {
  compatible: boolean;
  relation: HarmonicRelation;
  label: string;
  score: number; // 0..100
}

export function parseCamelotKey(key: string): CamelotKeyParsed | null {
  if (!key) return null;
  const cleaned = key.trim().toUpperCase();
  const match = cleaned.match(/^(1[0-2]|[1-9])([AB])$/);
  if (!match) return null;
  return {
    number: parseInt(match[1], 10),
    letter: match[2] as 'A' | 'B',
  };
}

export function getHarmonicCompatibility(
  keyA: string,
  keyB: string
): HarmonicMatchResult {
  const a = parseCamelotKey(keyA);
  const b = parseCamelotKey(keyB);
  if (!a || !b) {
    return {
      compatible: false,
      relation: 'clash',
      label: 'Clave desconocida',
      score: 0,
    };
  }

  if (a.number === b.number && a.letter === b.letter) {
    return {
      compatible: true,
      relation: 'perfect',
      label: 'Misma clave · Mezcla perfecta',
      score: 100,
    };
  }

  if (a.number === b.number && a.letter !== b.letter) {
    return {
      compatible: true,
      relation: 'relative',
      label: 'Relativa mayor/menor',
      score: 90,
    };
  }

  const diffForward = (b.number - a.number + 12) % 12;
  const diffBackward = (a.number - b.number + 12) % 12;

  if (a.letter === b.letter && (diffForward === 1 || diffBackward === 1)) {
    return {
      compatible: true,
      relation: 'adjacent',
      label: diffForward === 1 ? 'Subida armónica (+1)' : 'Bajada armónica (-1)',
      score: 95,
    };
  }

  if (a.letter === b.letter && diffForward === 2) {
    return {
      compatible: true,
      relation: 'energy',
      label: 'Salto de energía (+2)',
      score: 78,
    };
  }

  return {
    compatible: false,
    relation: 'clash',
    label: 'Cruce tonal · Usar filtro/loop',
    score: 25,
  };
}

/**
 * Calculates pitch % offset required so a track at `sourceBpm` plays at `targetBpm`.
 * Supports half-time / double-time automatic snapping (e.g. 64 <-> 128 BPM) and clamps to pitchRange.
 */
export function calculateSyncedPitch(
  sourceBpm: number,
  targetBpm: number,
  pitchRange: 8 | 16 = 16
): { pitchPercent: number; effectiveBpm: number; clamped: boolean } {
  if (sourceBpm <= 0 || targetBpm <= 0) {
    return { pitchPercent: 0, effectiveBpm: sourceBpm, clamped: false };
  }

  let adjustedTarget = targetBpm;
  if (targetBpm > sourceBpm * 1.6) {
    adjustedTarget = targetBpm / 2;
  } else if (targetBpm < sourceBpm * 0.6) {
    adjustedTarget = targetBpm * 2;
  }

  const rawPercent = ((adjustedTarget - sourceBpm) / sourceBpm) * 100;
  const clampedPercent = Math.max(-pitchRange, Math.min(pitchRange, rawPercent));
  const roundedPercent = Math.round(clampedPercent * 100) / 100;
  const effectiveBpm = Math.round(sourceBpm * (1 + roundedPercent / 100) * 10) / 10;

  return {
    pitchPercent: roundedPercent,
    effectiveBpm,
    clamped: Math.abs(rawPercent) > pitchRange,
  };
}

export function calculateEffectiveBpm(baseBpm: number, pitchPercent: number): number {
  if (baseBpm <= 0) return 0;
  return Math.round(baseBpm * (1 + pitchPercent / 100) * 10) / 10;
}

/**
 * Computes gain for Deck A and Deck B given crossfader (-1..+1) and curve mode.
 */
export function computeCrossfaderGains(
  crossfader: number,
  curve: 'blend' | 'cut'
): { gainA: number; gainB: number } {
  const x = Math.max(-1, Math.min(1, crossfader));
  const normalized = (x + 1) / 2; // 0 = full A, 0.5 = center, 1 = full B

  if (curve === 'cut') {
    const gainA = normalized <= 0.85 ? 1 : (1 - normalized) / 0.15;
    const gainB = normalized >= 0.15 ? 1 : normalized / 0.15;
    return {
      gainA: Math.round(Math.max(0, Math.min(1, gainA)) * 1000) / 1000,
      gainB: Math.round(Math.max(0, Math.min(1, gainB)) * 1000) / 1000,
    };
  }

  // Equal-power DJ blend curve
  const gainA = Math.cos(normalized * Math.PI * 0.5);
  const gainB = Math.sin(normalized * Math.PI * 0.5);
  return {
    gainA: Math.round(gainA * 1000) / 1000,
    gainB: Math.round(gainB * 1000) / 1000,
  };
}

export function buildPlatformLinks(artist: string, title: string): PlatformLinks {
  const query = encodeURIComponent(`${artist} ${title}`.trim());
  return {
    youtube: `https://www.youtube.com/results?search_query=${query}`,
    spotify: `https://open.spotify.com/search/${query}`,
    soundcloud: `https://soundcloud.com/search?q=${query}`,
    mixcloud: `https://www.mixcloud.com/search/?q=${query}`,
    beatport: `https://www.beatport.com/search?q=${query}`,
    appleMusic: `https://music.apple.com/search?term=${query}`,
    bandcamp: `https://bandcamp.com/search?q=${query}`,
  };
}

export function detectSocialPlatform(rawUrl: string): {
  valid: boolean;
  platform: SocialPlatform;
  label: string;
  normalizedUrl: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, platform: 'other', label: 'Enlace vacío', normalizedUrl: '' };
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { valid: false, platform: 'other', label: 'URL inválida', normalizedUrl: trimmed };
  }

  if (!parsed.hostname.includes('.')) {
    return { valid: false, platform: 'other', label: 'URL inválida', normalizedUrl: trimmed };
  }

  const host = parsed.hostname.toLowerCase();
  if (host.includes('youtube.com') || host.includes('youtu.be')) {
    return { valid: true, platform: 'youtube', label: 'YouTube', normalizedUrl: parsed.href };
  }
  if (host.includes('soundcloud.com') || host.includes('on.soundcloud.com')) {
    return { valid: true, platform: 'soundcloud', label: 'SoundCloud', normalizedUrl: parsed.href };
  }
  if (host.includes('mixcloud.com')) {
    return { valid: true, platform: 'mixcloud', label: 'Mixcloud', normalizedUrl: parsed.href };
  }
  if (host.includes('instagram.com') || host.includes('instagr.am')) {
    return { valid: true, platform: 'instagram', label: 'Instagram', normalizedUrl: parsed.href };
  }
  if (host.includes('tiktok.com') || host.includes('vm.tiktok.com')) {
    return { valid: true, platform: 'tiktok', label: 'TikTok', normalizedUrl: parsed.href };
  }
  if (host.includes('boilerroom.tv')) {
    return { valid: true, platform: 'boilerroom', label: 'Boiler Room', normalizedUrl: parsed.href };
  }
  if (host.includes('1001tracklists.com')) {
    return { valid: true, platform: 'tracklists', label: '1001Tracklists', normalizedUrl: parsed.href };
  }

  return { valid: true, platform: 'other', label: host.replace(/^www\./, ''), normalizedUrl: parsed.href };
}

export function formatTimestamp(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function parseTimestampToSeconds(ts: string): number {
  if (!ts) return 0;
  const parts = ts
    .trim()
    .split(':')
    .map((n) => parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] || 0;
}

export function generateTimestampText(sessionTitle: string, tracks: TrackItem[]): string {
  const header = `${sessionTitle}\n${'─'.repeat(Math.min(48, Math.max(12, sessionTitle.length)))}\n`;
  const lines = tracks.map(
    (t) =>
      `${t.timestamp}  ${t.artist} - ${t.title} [${t.bpm} BPM · ${t.camelotKey}]`
  );
  return header + lines.join('\n');
}

export function generateCueSheet(
  sessionTitle: string,
  djName: string,
  fileName: string,
  tracks: TrackItem[]
): string {
  const safeTitle = sessionTitle.replace(/"/g, "'");
  const safeDj = djName.replace(/"/g, "'");
  const safeFile = fileName.replace(/"/g, "'");

  const lines: string[] = [
    `PERFORMER "${safeDj}"`,
    `TITLE "${safeTitle}"`,
    `FILE "${safeFile}" MP3`,
  ];

  tracks.forEach((track, idx) => {
    const trackNum = String(idx + 1).padStart(2, '0');
    const totalSec = Math.max(0, Math.floor(track.timestampSec));
    const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const secs = String(totalSec % 60).padStart(2, '0');
    lines.push(`  TRACK ${trackNum} AUDIO`);
    lines.push(`    TITLE "${track.title.replace(/"/g, "'")}"`);
    lines.push(`    PERFORMER "${track.artist.replace(/"/g, "'")}"`);
    lines.push(`    REM BPM ${track.bpm}`);
    lines.push(`    REM KEY ${track.camelotKey}`);
    lines.push(`    INDEX 01 ${mins}:${secs}:00`);
  });

  return lines.join('\n');
}

/**
 * Maps a Camelot key (1A..12B) to a musical root frequency in Hz (bass register 40–85 Hz)
 * for accurate harmonic synth groove previews.
 */
export function camelotToRootFreq(camelotKey: string): number {
  const map: Record<string, number> = {
    '1A': 51.91, // Abm
    '2A': 58.27, // Ebm
    '3A': 58.27, // Bbm
    '4A': 43.65, // Fm
    '5A': 65.41, // Cm
    '6A': 49.0, // Gm
    '7A': 73.42, // Dm
    '8A': 55.0, // Am
    '9A': 41.2, // Em
    '10A': 61.74, // Bm
    '11A': 46.25, // F#m
    '12A': 69.3, // C#m
    '1B': 61.74, // B
    '2B': 46.25, // F#
    '3B': 69.3, // Db
    '4B': 51.91, // Ab
    '5B': 77.78, // Eb
    '6B': 58.27, // Bb
    '7B': 43.65, // F
    '8B': 65.41, // C
    '9B': 49.0, // G
    '10B': 73.42, // D
    '11B': 55.0, // A
    '12B': 41.2, // E
  };
  return map[camelotKey.trim().toUpperCase()] ?? 55.0;
}
