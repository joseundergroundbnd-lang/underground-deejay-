import test from 'node:test';
import assert from 'node:assert/strict';
import {
  camelotToMusicalScale,
  computeMixCueMarkers,
  evaluateMixCoachStep,
  scoreDropTiming,
} from './mixCoach';
import type { DeckState, MixerState, TrackItem } from '../types/dj';
import { buildPlatformLinks } from './djMath';

function makeTrack(id: string, title: string, bpm: number, camelotKey: string): TrackItem {
  return {
    id,
    position: 1,
    timestamp: '00:00',
    timestampSec: 0,
    title,
    artist: 'Test DJ',
    bpm,
    camelotKey,
    genre: 'Techno',
    energy: 8,
    links: buildPlatformLinks('Test DJ', title),
  };
}

function makeDeck(id: 'A' | 'B', overrides: Partial<DeckState> = {}): DeckState {
  return {
    id,
    track: makeTrack(`t-${id}`, `Track ${id}`, id === 'A' ? 132 : 134, '8A'),
    isPlaying: false,
    currentTime: 0,
    duration: 240,
    pitchPercent: 0,
    pitchRange: 16,
    rpm: 33,
    syncEnabled: false,
    isMaster: id === 'A',
    cuePoint: 0,
    hotCues: [null, null, null, null],
    loopBeats: 0,
    hasRealAudio: false,
    ...overrides,
  };
}

const BASE_MIXER: MixerState = {
  crossfader: 0,
  crossfaderCurve: 'blend',
  masterVolume: 0.85,
  chA: { volume: 0.85, trim: 0, eqHigh: 0, eqMid: 0, eqLow: 0, filter: 0, cueActive: false },
  chB: { volume: 0.85, trim: 0, eqHigh: 0, eqMid: 0, eqLow: 0, filter: 0, cueActive: false },
  fxType: 'echo',
  fxTarget: 'MASTER',
  fxEnabled: false,
  fxDepth: 0.4,
  fxBeats: 1,
};

test('camelotToMusicalScale maps Camelot notation to short key and Spanish scale name', () => {
  const am = camelotToMusicalScale('8A');
  assert.equal(am.shortKey, 'Am');
  assert.equal(am.spanishName, 'La menor');

  const gb = camelotToMusicalScale('2B');
  assert.equal(gb.shortKey, 'Gb');
  assert.equal(gb.spanishName, 'Sol♭ mayor');
});

test('computeMixCueMarkers returns phrase-aligned mix-out, practice lead-in, and bass swap points', () => {
  const track = makeTrack('t1', 'Subzero', 120, '8A'); // 1 beat = 0.5s, 1 bar = 2s, 8 bars = 16s
  const markers = computeMixCueMarkers(track, 240);
  assert.equal(markers.beatSec, 0.5);
  assert.equal(markers.barSec, 2);
  assert.ok(markers.mixOutSec > 100 && markers.mixOutSec < 220);
  assert.equal(markers.mixOutSec - markers.practiceLeadInSec, 8); // 4 bars = 16 beats = 8s
  assert.equal(markers.bassSwapSec - markers.mixOutSec, 8);
});

test('evaluateMixCoachStep walks a beginner through sync, drop cue, bass swap, and fade out', () => {
  const deckA = makeDeck('A', { isPlaying: true, currentTime: 10 });
  const deckB = makeDeck('B', { isPlaying: false });

  // 1. BPM mismatch -> asks user to hit SYNC
  const step1 = evaluateMixCoachStep(deckA, deckB, BASE_MIXER);
  assert.equal(step1.phase, 'sync_needed');

  // 2. Synced BPM -> approaching mixOutSec -> drop_now at marker
  const markers = computeMixCueMarkers(deckA.track, 240, 132);
  const deckBSynced = makeDeck('B', {
    track: makeTrack('t-B', 'Track B', 132, '8A'),
    isPlaying: false,
    syncEnabled: true,
  });

  const stepDrop = evaluateMixCoachStep(
    { ...deckA, currentTime: markers.mixOutSec - 0.3 },
    deckBSynced,
    BASE_MIXER
  );
  assert.equal(stepDrop.phase, 'drop_now');
  assert.equal(stepDrop.isDropWindow, true);

  // 3. Both playing -> guides bass swap
  const stepBass = evaluateMixCoachStep(
    { ...deckA, currentTime: markers.mixOutSec + 2 },
    { ...deckBSynced, isPlaying: true, currentTime: 2 },
    BASE_MIXER
  );
  assert.equal(stepBass.phase, 'bass_swap');

  // 4. Bass cut on A -> guides fade out
  const stepFade = evaluateMixCoachStep(
    { ...deckA, currentTime: markers.mixOutSec + 10 },
    { ...deckBSynced, isPlaying: true, currentTime: 10 },
    {
      ...BASE_MIXER,
      chA: { ...BASE_MIXER.chA, eqLow: -0.6 },
    }
  );
  assert.equal(stepFade.phase, 'fade_out');
});

test('scoreDropTiming rewards releasing right on the phrase marker', () => {
  const perfect = scoreDropTiming(160.1, 160, 0.5);
  assert.equal(perfect.accuracy, 99);
  const late = scoreDropTiming(164, 160, 0.5);
  assert.equal(late.accuracy, 65);
});
