import { clearSessionCookie, sendJson, verifyCsrfOrigin } from '../../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  if (!verifyCsrfOrigin(req, res)) {
    return;
  }

  clearSessionCookie(res, req);
  return sendJson(res, 200, { ok: true });
}
