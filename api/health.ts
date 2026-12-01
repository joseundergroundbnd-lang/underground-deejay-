import type { IncomingMessage, ServerResponse } from 'node:http';
import { forwardToApi } from './_expressApp.js';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return forwardToApi(req, res, '/api/health');
}
