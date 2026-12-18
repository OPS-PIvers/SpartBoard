import { onRequest } from 'firebase-functions/v2/https';
import { TOOL_PUBLIC_JWKS } from './toolJwks';

export const ltiJwks = onRequest(
  { region: 'us-central1', cors: true, memory: '256MiB' },
  (_req, res) => {
    res.set('Cache-Control', 'public, max-age=3600');
    res.status(200).json(TOOL_PUBLIC_JWKS);
  }
);
