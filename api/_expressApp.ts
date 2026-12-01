import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../src/server/createApiApp';

const app = createApiApp();

export function forwardToApi(
  req: IncomingMessage & { url?: string },
  res: ServerResponse,
  expectedPath?: string
) {
  if (expectedPath) {
    const rawUrl = req.url || '/';
    const qIdx = rawUrl.indexOf('?');
    const query = qIdx >= 0 ? rawUrl.slice(qIdx) : '';
    const pathname = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
    if (!pathname.startsWith('/api/')) {
      req.url = `${expectedPath}${query}`;
    }
  }
  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}

export default app;
