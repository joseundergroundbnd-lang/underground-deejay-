import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractJsonLdTracksFromHtml,
  extractYouTubeChaptersFromHtml,
  formatFriendlyApiError,
  hydrateParsedTracks,
  mergeParsedTracklists,
  parseTracklistFromText,
} from './tracklistParser';

test('parseTracklistFromText extracts leading and trailing timestamps with artist and title', () => {
  const description = `
    Tracklist:
    00:00 Ben Klock - Subzero
    05:42 - Rødhåd – Blindness
    [11:25] DVS1 - Black Russian
    01:02:15 Freddy K — KEY 014
    https://instagram.com/test
    Traumer - Hoodlum 16:40
  `;

  const parsed = parseTracklistFromText(description);
  assert.equal(parsed.length, 5);
  assert.equal(parsed[0].timestamp, '00:00');
  assert.equal(parsed[0].artist, 'Ben Klock');
  assert.equal(parsed[0].title, 'Subzero');

  assert.equal(parsed[1].timestamp, '05:42');
  assert.equal(parsed[1].artist, 'Rødhåd');
  assert.equal(parsed[1].title, 'Blindness');

  assert.equal(parsed[3].timestamp, '16:40');
  assert.equal(parsed[3].artist, 'Traumer');
  assert.equal(parsed[3].title, 'Hoodlum');

  assert.equal(parsed[4].timestamp, '01:02:15');
  assert.equal(parsed[4].artist, 'Freddy K');
});

test('hydrateParsedTracks builds listening links for every extracted track', () => {
  const parsed = parseTracklistFromText('00:00 Chris Stussy - All Night Long');
  const tracks = hydrateParsedTracks(parsed, 'Minimal House', 128);
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].bpm, 128);
  assert.ok(tracks[0].links.youtube.includes('Chris%20Stussy'));
  assert.ok(tracks[0].links.spotify.includes('All%20Night%20Long'));
});

test('formatFriendlyApiError translates raw 429 RESOURCE_EXHAUSTED JSON into clean Spanish guidance', () => {
  const raw429 = new Error(
    '{"error":{"code":429,"message":"You exceeded your current quota","status":"RESOURCE_EXHAUSTED"}}'
  );
  const formatted = formatFriendlyApiError(raw429);
  assert.equal(formatted.status, 429);
  assert.ok(formatted.message.includes('Settings > Secrets'));
  assert.ok(!formatted.message.includes('RESOURCE_EXHAUSTED'));
});

test('extractYouTubeChaptersFromHtml parses official YouTube chapterRenderer markers', () => {
  const html = `
    "chapterRenderer":{"title":{"simpleText":"Ben Klock - Subzero"},"timeRangeStartMillis":0},
    "chapterRenderer":{"title":{"simpleText":"Rødhåd - Blindness"},"timeRangeStartMillis":340000}
  `;
  const chapters = extractYouTubeChaptersFromHtml(html);
  assert.equal(chapters.length, 2);
  assert.equal(chapters[0].artist, 'Ben Klock');
  assert.equal(chapters[1].timestamp, '05:40');
  assert.equal(chapters[1].title, 'Blindness');
});

test('extractJsonLdTracksFromHtml parses Schema.org track lists from DJ mix pages', () => {
  const html = `
    <script type="application/ld+json">
      {"@type":"MusicPlaylist","track":[{"name":"Subzero","byArtist":{"name":"Ben Klock"},"startOffset":0},{"name":"DVS1 - Black Russian","startOffset":310}]}
    </script>
  `;
  const tracks = extractJsonLdTracksFromHtml(html);
  assert.equal(tracks.length, 2);
  assert.equal(tracks[0].artist, 'Ben Klock');
  assert.equal(tracks[1].artist, 'DVS1');
  assert.equal(tracks[1].timestamp, '05:10');
});

test('parseTracklistFromText falls back to numbered/bulleted Mixcloud descriptions without timestamps', () => {
  const mixcloudDesc = `
    Tracklist:
    1. Maceo Plex - Conjure Superstar
    2. Solomun - Home
    3. Dixon - Transmoderna
    4. Ame - Rej
  `;
  const parsed = parseTracklistFromText(mixcloudDesc);
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0].artist, 'Maceo Plex');
  assert.equal(parsed[0].title, 'Conjure Superstar');
  assert.equal(parsed[3].artist, 'Ame');
  assert.equal(parsed[3].title, 'Rej');
});

test('mergeParsedTracklists combines partial Mixcloud copyright sections with full description tracklist', () => {
  const sections = [
    { timestamp: '00:00', timestampSec: 0, artist: 'Ben Klock', title: 'Subzero' },
    { timestamp: '12:00', timestampSec: 720, artist: 'DVS1', title: 'Black Russian' },
  ];
  const description = parseTracklistFromText(`
    00:00 Ben Klock - Subzero
    05:30 Rødhåd - Blindness
    12:00 DVS1 - Black Russian
    18:45 Freddy K - KEY 014
  `);
  const merged = mergeParsedTracklists([sections, description]);
  assert.equal(merged.length, 4);
  assert.equal(merged[1].artist, 'Rødhåd');
  assert.equal(merged[3].artist, 'Freddy K');
});

