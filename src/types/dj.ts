export type DeckId = 'A' | 'B';

export type BoothHardwareMode = 'technics' | 'pioneer';

export type SocialPlatform =
  | 'youtube'
  | 'soundcloud'
  | 'mixcloud'
  | 'instagram'
  | 'tiktok'
  | 'boilerroom'
  | 'tracklists'
  | 'upload'
  | 'other';

export interface PlatformLinks {
  youtube: string;
  spotify: string;
  soundcloud: string;
  mixcloud: string;
  beatport: string;
  appleMusic: string;
  bandcamp: string;
}

export interface TrackItem {
  id: string;
  position: number;
  timestamp: string;
  timestampSec: number;
  title: string;
  artist: string;
  label?: string;
  year?: string;
  bpm: number;
  camelotKey: string;
  musicalKey?: string;
  genre: string;
  energy: number; // 1 to 10
  confidence?: number; // 0 to 100
  transitionNote?: string;
  links: PlatformLinks;
  audioUrl?: string; // Object URL when backed by uploaded audio
  audioOffsetSec?: number; // Offset within uploaded mix
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface MixSession {
  id: string;
  title: string;
  djName: string;
  platform: SocialPlatform;
  sourceUrl?: string;
  uploadedFileName?: string;
  uploadedAudioUrl?: string;
  durationSec: number;
  durationLabel: string;
  avgBpm: number;
  dominantGenre: string;
  analyzedAt: string;
  summary?: string;
  tracks: TrackItem[];
  sources?: GroundingSource[];
}

export interface DeckState {
  id: DeckId;
  track: TrackItem | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  pitchPercent: number; // -16 to +16
  pitchRange: 8 | 16;
  rpm: 33 | 45;
  syncEnabled: boolean;
  isMaster: boolean;
  cuePoint: number;
  hotCues: (number | null)[];
  loopBeats: 0 | 4 | 8 | 16;
  customAudioName?: string;
  hasRealAudio: boolean;
}

export interface ChannelMixerState {
  volume: number; // 0 to 1
  trim: number; // -12 to +12 dB
  eqHigh: number; // -1 to +1 (0 neutral, -1 kill)
  eqMid: number; // -1 to +1
  eqLow: number; // -1 to +1
  filter: number; // -1 (LPF) to +1 (HPF), 0 neutral
  cueActive: boolean;
}

export type BeatFxType = 'echo' | 'reverb' | 'filter' | 'flanger';

export interface MixerState {
  crossfader: number; // -1 (full A) to +1 (full B)
  crossfaderCurve: 'blend' | 'cut';
  masterVolume: number; // 0 to 1
  chA: ChannelMixerState;
  chB: ChannelMixerState;
  fxType: BeatFxType;
  fxTarget: 'A' | 'B' | 'MASTER';
  fxEnabled: boolean;
  fxDepth: number; // 0 to 1
  fxBeats: 0.5 | 1 | 2;
}

export interface CrateEntry {
  track: TrackItem;
  sessionTitle: string;
  savedAt: string;
}
