import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPlatformLinks,
  calculateEffectiveBpm,
  calculateSyncedPitch,
  computeCrossfaderGains,
  detectSocialPlatform,
  formatTimestamp,
  generateCueSheet,
  getHarmonicCompatibility,
  parseCamelotKey,
  parseTimestampToSeconds,
} from './djMath';

test('Camelot harmonic compatibility detects perfect, adjacent, relative, energy, and clash', () => {
  assert.deepEqual(parseCamelotKey('8a'), { number: 8, letter: 'A' });
  assert.equal(parseCamelotKey('invalid'), null);

  assert.equal(getHarmonicCompatibility('8A', '8A').relation, 'perfect');
  assert.equal(getHarmonicCompatibility('8A', '9A').compatible, true);
  assert.equal(getHarmonicCompatibility('12A', '1A').relation, 'adjacent');
  assert.equal(getHarmonicCompatibility('1A', '12A').relation, 'adjacent');
  assert.equal(getHarmonicCompatibility('8A', '8B').relation, 'relative');
  assert.equal(getHarmonicCompatibility('8A', '10A').relation, 'energy');
  assert.equal(getHarmonicCompatibility('8A', '3B').compatible, false);
});

test('Sync pitch calculation matches target BPM and clamps within range', () => {
  const exact = calculateSyncedPitch(125, 130, 16);
  assert.equal(exact.pitchPercent, 4);
  assert.equal(exact.effectiveBpm, 130);
  assert.equal(exact.clamped, false);

  const clamped = calculateSyncedPitch(100, 130, 8);
  assert.equal(clamped.pitchPercent, 8);
  assert.equal(clamped.clamped, true);

  // Double-time/half-time automatic sync (65 BPM synced to 130 BPM -> 0%)
  const halfTime = calculateSyncedPitch(65, 130, 16);
  assert.equal(halfTime.pitchPercent, 0);

  assert.equal(calculateEffectiveBpm(128, 2.5), 131.2);
});

test('Crossfader curves compute equal-power blend and sharp cut', () => {
  const centerBlend = computeCrossfaderGains(0, 'blend');
  assert.ok(centerBlend.gainA > 0.7 && centerBlend.gainA < 0.72);
  assert.ok(centerBlend.gainB > 0.7 && centerBlend.gainB < 0.72);

  const fullA = computeCrossfaderGains(-1, 'blend');
  assert.equal(fullA.gainA, 1);
  assert.equal(fullA.gainB, 0);

  const centerCut = computeCrossfaderGains(0, 'cut');
  assert.equal(centerCut.gainA, 1);
  assert.equal(centerCut.gainB, 1);
});

test('Social platform detection validates URLs across DJ platforms', () => {
  assert.equal(detectSocialPlatform('').valid, false);
  assert.equal(detectSocialPlatform('not-a-url').valid, false);

  const yt = detectSocialPlatform('https://www.youtube.com/watch?v=abc123');
  assert.equal(yt.valid, true);
  assert.equal(yt.platform, 'youtube');

  const sc = detectSocialPlatform('soundcloud.com/horberlin/live-set');
  assert.equal(sc.valid, true);
  assert.equal(sc.platform, 'soundcloud');

  const ig = detectSocialPlatform('https://www.instagram.com/reel/xyz/');
  assert.equal(ig.valid, true);
  assert.equal(ig.platform, 'instagram');

  const mc = detectSocialPlatform('https://www.mixcloud.com/residentadvisor/set/');
  assert.equal(mc.valid, true);
  assert.equal(mc.platform, 'mixcloud');
});

test('Timestamp parsing, formatting, platform links, and CUE sheet export', () => {
  assert.equal(formatTimestamp(0), '00:00');
  assert.equal(formatTimestamp(275), '04:35');
  assert.equal(formatTimestamp(3665), '01:01:05');

  assert.equal(parseTimestampToSeconds('04:35'), 275);
  assert.equal(parseTimestampToSeconds('01:01:05'), 3665);

  const links = buildPlatformLinks('Ben Klock', 'Subzero');
  assert.ok(links.spotify.includes('Ben%20Klock%20Subzero'));
  assert.ok(links.youtube.includes('Ben%20Klock%20Subzero'));
  assert.ok(links.mixcloud.includes('Ben%20Klock%20Subzero'));
  assert.ok(links.soundcloud.includes('Ben%20Klock%20Subzero'));

  const cue = generateCueSheet('Berlin Night', 'Underground DJ', 'set.mp3', [
    {
      id: 't1',
      position: 1,
      timestamp: '00:00',
      timestampSec: 0,
      title: 'Subzero',
      artist: 'Ben Klock',
      bpm: 132,
      camelotKey: '8A',
      genre: 'Techno',
      energy: 8,
      links,
    },
  ]);
  assert.ok(cue.includes('TRACK 01 AUDIO'));
  assert.ok(cue.includes('PERFORMER "Ben Klock"'));
  assert.ok(cue.includes('INDEX 01 00:00:00'));
});
