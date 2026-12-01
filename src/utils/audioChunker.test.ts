import assert from 'node:assert/strict';
import test from 'node:test';
import {
  alignMp3FrameOffset,
  downsampleToMono,
  encodeMonoWav,
  estimateWindowBpm,
  MAX_VERCEL_SAFE_CHUNK_BYTES,
  mergeAnalyzedTrackChunks,
  normalizeAudioMimeType,
  parseWavHeader,
  planAudioChunks,
  planByteSliceChunks,
} from './audioChunker';

test('planAudioChunks covers short, medium, and multi-hour sessions with <= 550 KB chunks every ~2 min', () => {
  const shortPlan = planAudioChunks(22);
  assert.equal(shortPlan.length, 1);
  assert.deepEqual(shortPlan[0], { index: 0, startSec: 0, endSec: 22 });

  const mediumPlan = planAudioChunks(10 * 60); // 10 min
  assert.ok(mediumPlan.length >= 16 && mediumPlan.length <= 36);
  assert.equal(mediumPlan[0].startSec, 0);
  assert.equal(mediumPlan[mediumPlan.length - 1].endSec, 600);
  // Check overlap exists between adjacent medium windows
  assert.ok(mediumPlan[1].startSec < mediumPlan[0].endSec);

  const twoHourPlan = planAudioChunks(120 * 60); // 2 hours
  assert.ok(twoHourPlan.length >= 24 && twoHourPlan.length <= 36);
  assert.equal(twoHourPlan[0].startSec, 0);
  assert.ok(twoHourPlan[twoHourPlan.length - 1].endSec >= 119 * 60);
  // Every window at 12kHz mono 16-bit WAV is strictly <= 550 KB
  for (const w of twoHourPlan) {
    assert.ok((w.endSec - w.startSec) * 12000 * 2 + 44 < 560 * 1024);
  }
});

test('planByteSliceChunks slices 130 MB DJ set into ~35 dense <= 480 KB proxy-safe chunks', () => {
  const fileSize130 = 130 * 1024 * 1024; // 130 MB DJ session
  const durationSec = 4200; // 70 min
  const targetChunks = Math.min(36, Math.max(18, Math.ceil(durationSec / 120)));
  const slices = planByteSliceChunks(
    fileSize130,
    durationSec,
    MAX_VERCEL_SAFE_CHUNK_BYTES,
    targetChunks
  );

  assert.equal(slices.length, 35);
  for (const s of slices) {
    assert.ok(s.endByte - s.startByte <= MAX_VERCEL_SAFE_CHUNK_BYTES);
    assert.ok(s.endByte - s.startByte <= 480 * 1024);
    assert.ok(s.endSec > s.startSec);
  }
  assert.equal(slices[0].startSec, 0);
  assert.ok(slices[slices.length - 1].endSec >= 4150);
});

test('alignMp3FrameOffset locates valid MPEG sync header and normalizeAudioMimeType fixes browser quirks', () => {
  const bytes = new Uint8Array(64);
  bytes.fill(0x11);
  // Place a valid MPEG-1 Layer 3 128kbps 44.1kHz frame sync header at index 23: FF FB 90 00
  bytes[23] = 0xff;
  bytes[24] = 0xfb;
  bytes[25] = 0x90;
  bytes[26] = 0x00;
  assert.equal(alignMp3FrameOffset(bytes), 23);

  assert.equal(normalizeAudioMimeType('audio/mp3', 'set.mp3'), 'audio/mpeg');
  assert.equal(normalizeAudioMimeType('audio/x-m4a', 'set.m4a'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('audio/x-wav', 'set.wav'), 'audio/wav');
  assert.equal(normalizeAudioMimeType('application/octet-stream', 'club_mix.flac'), 'audio/flac');
});

test('encodeMonoWav and parseWavHeader round-trip cleanly with valid RIFF geometry', () => {
  const sampleRate = 16000;
  const samples = new Float32Array(sampleRate * 2); // 2 seconds
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
  }

  const wavBytes = encodeMonoWav(samples, sampleRate);
  assert.equal(wavBytes.byteLength, 44 + samples.length * 2);

  const parsed = parseWavHeader(wavBytes, wavBytes.byteLength);
  assert.ok(parsed);
  assert.equal(parsed.sampleRate, 16000);
  assert.equal(parsed.numChannels, 1);
  assert.equal(parsed.bitsPerSample, 16);
  assert.equal(Math.round(parsed.durationSec), 2);
});

test('downsampleToMono reduces 48kHz stereo to 16kHz mono accurately', () => {
  const left = new Float32Array(48000).fill(0.8);
  const right = new Float32Array(48000).fill(0.2);
  const mono = downsampleToMono([left, right], 48000, 16000, 0, 48000);

  assert.equal(mono.length, 16000);
  assert.ok(Math.abs(mono[100] - 0.5) < 0.01);
});

test('estimateWindowBpm detects a steady 128 BPM synthetic kick pulse', () => {
  const sampleRate = 16000;
  const durationSec = 16;
  const samples = new Float32Array(sampleRate * durationSec);
  const beatInterval = 60 / 128; // 0.46875s

  for (let beat = 0; beat < durationSec / beatInterval; beat++) {
    const startIdx = Math.floor(beat * beatInterval * sampleRate);
    for (let k = 0; k < 600 && startIdx + k < samples.length; k++) {
      const env = Math.exp(-k / 150);
      samples[startIdx + k] = Math.sin((2 * Math.PI * 60 * k) / sampleRate) * env;
    }
  }

  const bpm = estimateWindowBpm(samples, sampleRate);
  assert.ok(bpm !== null);
  assert.ok(Math.abs(bpm - 128) <= 2.5, `Expected ~128 BPM, got ${bpm}`);
});

test('mergeAnalyzedTrackChunks deduplicates overlapping tracks and preserves earliest timestamp + best metadata', () => {
  const merged = mergeAnalyzedTrackChunks([
    {
      timestampSec: 12,
      timestamp: '00:12',
      artist: 'Charlotte de Witte',
      title: 'Roar',
      bpm: 135,
      camelotKey: '8A',
      genre: 'Techno',
      energy: 8,
      confidence: 80,
      heardLyrics: 'feel the roar',
    },
    {
      timestampSec: 65,
      timestamp: '01:05',
      artist: 'Charlotte de Witte',
      title: 'Roar (Original Mix)',
      label: 'KNTXT',
      bpm: 135,
      camelotKey: '8A',
      genre: 'Techno',
      energy: 9,
      confidence: 94,
      sonicClues: 'acid 303',
    },
    {
      timestampSec: 250,
      timestamp: '04:10',
      artist: 'Amelie Lens',
      title: 'Feel It',
      bpm: 136,
      camelotKey: '9A',
      genre: 'Techno',
      energy: 9,
      confidence: 91,
    },
  ]);

  assert.equal(merged.length, 2);
  assert.equal(merged[0].timestampSec, 12);
  assert.equal(merged[0].label, 'KNTXT');
  assert.equal(merged[0].confidence, 94);
  assert.equal(merged[0].heardLyrics, 'feel the roar');
  assert.equal(merged[1].artist, 'Amelie Lens');
});

test('mergeAnalyzedTrackChunks does NOT collapse separate generic IDs and prefers fingerprinted links', () => {
  const merged = mergeAnalyzedTrackChunks([
    {
      timestampSec: 0,
      timestamp: '00:00',
      artist: 'ID (Sin huella acústica)',
      title: 'Tramo instrumental · techno groove',
      bpm: 132,
      camelotKey: '8A',
      genre: 'Techno',
      energy: 7,
      confidence: 45,
    },
    {
      timestampSec: 180,
      timestamp: '03:00',
      artist: 'ID (Sin huella acústica)',
      title: 'Tramo instrumental · acid 303',
      bpm: 133,
      camelotKey: '9A',
      genre: 'Techno',
      energy: 8,
      confidence: 45,
    },
    {
      timestampSec: 360,
      timestamp: '06:00',
      artist: 'Bicep',
      title: 'Glue',
      bpm: 130,
      camelotKey: '10A',
      genre: 'Breakbeat',
      energy: 9,
      confidence: 98,
      fingerprintProvider: 'acrcloud',
      directSpotifyUrl: 'https://open.spotify.com/track/2aJDlirz6v2a4HREki98cP',
    },
    {
      timestampSec: 420,
      timestamp: '07:00',
      artist: 'Bicep',
      title: 'Glue (Original Mix)',
      bpm: 130,
      camelotKey: '10A',
      genre: 'Electronic',
      energy: 9,
      confidence: 99,
    },
  ]);

  assert.equal(merged.length, 3);
  assert.equal(merged[0].timestampSec, 0);
  assert.equal(merged[1].timestampSec, 180);
  assert.equal(merged[2].artist, 'Bicep');
  assert.equal(merged[2].fingerprintProvider, 'acrcloud');
  assert.equal(merged[2].directSpotifyUrl, 'https://open.spotify.com/track/2aJDlirz6v2a4HREki98cP');
});
