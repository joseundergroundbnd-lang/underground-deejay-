import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApiApp } from './createApiApp';

test('createApiApp validates health, URL, audio chunk, and verify-tracks routes', async () => {
  const app = createApiApp();
  const server = app.listen(0, '127.0.0.1');

  try {
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as {
      ok: boolean;
      hasGeminiKey: boolean;
      fingerprintProvider: 'acrcloud' | 'audd' | null;
    };
    assert.equal(healthJson.ok, true);
    assert.equal(typeof healthJson.hasGeminiKey, 'boolean');
    assert.ok(
      healthJson.fingerprintProvider === null ||
        healthJson.fingerprintProvider === 'acrcloud' ||
        healthJson.fingerprintProvider === 'audd'
    );

    const badUrlRes = await fetch(`${baseUrl}/api/analyze-url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'not-a-valid-url' }),
    });
    assert.equal(badUrlRes.status, 400);
    const badUrlJson = (await badUrlRes.json()) as { error?: string };
    assert.ok(badUrlJson.error && badUrlJson.error.length > 0);

    const missingAudioRes = await fetch(`${baseUrl}/api/analyze-audio`, {
      method: 'POST',
    });
    assert.equal(missingAudioRes.status, 400);

    const missingChunkRes = await fetch(`${baseUrl}/api/analyze-audio-chunk`, {
      method: 'POST',
    });
    assert.equal(missingChunkRes.status, 400);

    const missingJsonChunkRes = await fetch(`${baseUrl}/api/analyze-audio-chunk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: 'set_130mb.mp3', audioBase64: '' }),
    });
    assert.equal(missingJsonChunkRes.status, 400);

    const emptyVerifyRes = await fetch(`${baseUrl}/api/verify-tracks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: 'test.mp3', candidates: [] }),
    });
    assert.equal(emptyVerifyRes.status, 400);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});
