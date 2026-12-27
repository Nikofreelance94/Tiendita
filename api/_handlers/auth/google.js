import crypto from 'node:crypto';
import { loadLocalEnv } from '../../_lib/env.js';
import { resolveOAuthBaseUrl, setOAuthStateCookie } from '../../_lib/auth.js';

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';

function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.statusCode = 405;
    res.end('Method Not Allowed');
    return;
  }

  try {
    loadLocalEnv();
    const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
    const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();

    if (!clientId || !clientSecret) {
      console.error('[google-auth] Credenciales de Google OAuth no configuradas.');
      return redirect(res, '/login?error=google_unavailable');
    }

    const state = crypto.randomBytes(32).toString('hex');
    setOAuthStateCookie(res, state, req);

    const baseUrl = resolveOAuthBaseUrl(req);
    const redirectUri = `${baseUrl}/api/auth/google-callback`;

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });

    return redirect(res, `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`);
  } catch (err) {
    console.error('[google-auth] Error iniciando flujo OAuth:', err);
    return redirect(res, '/login?error=google_failed');
  }
}
