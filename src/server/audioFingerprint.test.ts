import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAcrCloudSignature,
  parseAcrCloudResponse,
  parseAudDResponse,
} from './audioFingerprint';

test('buildAcrCloudSignature produces deterministic base64 HMAC-SHA1', () => {
  const sig = buildAcrCloudSignature('test_key', 'test_secret', '1700000000');
  assert.equal(typeof sig, 'string');
  assert.ok(sig.length >= 20);
  // Deterministic check
  assert.equal(sig, buildAcrCloudSignature('test_key', 'test_secret', '1700000000'));
  assert.notEqual(sig, buildAcrCloudSignature('test_key', 'test_secret', '1700000001'));
});

test('parseAcrCloudResponse extracts verified artist, title, label, year, and direct Spotify/YouTube links', () => {
  const match = parseAcrCloudResponse({
    status: { code: 0, msg: 'Success' },
    metadata: {
      music: [
        {
          title: 'Subzero (Low Score Bootleg)',
          artists: [{ name: 'Unknown' }],
          score: 62,
        },
        {
          title: 'Subzero',
          artists: [{ name: 'Ben Klock' }],
          label: 'Ostgut Ton',
          release_date: '2009-02-16',
          genres: [{ name: 'Techno' }],
          score: 98,
          play_offset_ms: 42500,
          external_metadata: {
            spotify: { track: { id: '3xSubzeroSpotifyId' } },
            youtube: { vid: 'dQw4w9WgXcQ' },
          },
        },
      ],
    },
  });

  assert.ok(match);
  assert.equal(match.provider, 'acrcloud');
  assert.equal(match.artist, 'Ben Klock');
  assert.equal(match.title, 'Subzero');
  assert.equal(match.label, 'Ostgut Ton');
  assert.equal(match.year, '2009');
  assert.equal(match.confidence, 98);
  assert.equal(match.spotifyUrl, 'https://open.spotify.com/track/3xSubzeroSpotifyId');
  assert.equal(match.youtubeUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

  // Non-zero status code returns null
  assert.equal(parseAcrCloudResponse({ status: { code: 1001 } }), null);
});

test('parseAudDResponse extracts verified track metadata and direct platform URLs', () => {
  const match = parseAudDResponse({
    status: 'success',
    result: {
      artist: 'Charlotte de Witte',
      title: 'Roar',
      label: 'KNTXT',
      release_date: '2024-03-15',
      spotify: {
        id: 'abc123',
        external_urls: { spotify: 'https://open.spotify.com/track/abc123' },
      },
      apple_music: {
        url: 'https://music.apple.com/track/123',
        genreNames: ['Techno'],
      },
    },
  });

  assert.ok(match);
  assert.equal(match.provider, 'audd');
  assert.equal(match.artist, 'Charlotte de Witte');
  assert.equal(match.title, 'Roar');
  assert.equal(match.year, '2024');
  assert.equal(match.spotifyUrl, 'https://open.spotify.com/track/abc123');
  assert.equal(match.appleMusicUrl, 'https://music.apple.com/track/123');

  // No match returns null
  assert.equal(parseAudDResponse({ status: 'success', result: null }), null);
});
