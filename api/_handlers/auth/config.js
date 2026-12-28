import { sendJson } from '../../_lib/auth.js';
import { resolvePublicTurnstileSiteKey } from '../../_lib/turnstile.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  return sendJson(res, 200, {
    turnstile_site_key: resolvePublicTurnstileSiteKey(),
  });
}
