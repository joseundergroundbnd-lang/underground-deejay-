import type { IncomingMessage, ServerResponse } from 'node:http';
import { forwardToApi } from './_expressApp.ts';

export const config = {
  api: {
    bodyParser: false,
  },
};

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return forwardToApi(req, res, '/api/analyze-audio-chunk');
}
