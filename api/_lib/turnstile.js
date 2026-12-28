import { loadLocalEnv } from './env.js';

// Claves de prueba oficiales de Cloudflare Turnstile (solo desarrollo local fuera de producción)
const CLOUDFLARE_DEV_TEST_SITE_KEY = '1x00000000000000000000AA';
const CLOUDFLARE_DEV_TEST_SECRET_KEY = '1x0000000000000000000000000000000AA';
const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const SITEVERIFY_TIMEOUT_MS = 5000;

function isLocalDevEnvironment() {
  loadLocalEnv();
  return (
    process.env.VERCEL_ENV !== 'production' &&
    process.env.VERCEL_ENV !== 'preview' &&
    String(process.env.APP_URL || 'http://localhost:3000').startsWith('http://localhost')
  );
}

export function resolvePublicTurnstileSiteKey() {
  loadLocalEnv();
  const configured = String(process.env.TURNSTILE_SITE_KEY || '').trim();
  const isPlaceholder = !configured || configured === '0x4...';
  if (!isPlaceholder) {
    return configured;
  }
  return isLocalDevEnvironment() ? CLOUDFLARE_DEV_TEST_SITE_KEY : '';
}

export function resolveTurnstileSecretKey() {
  loadLocalEnv();
  const configured = String(process.env.TURNSTILE_SECRET_KEY || '').trim();
  const isPlaceholder = !configured || configured === '0x4...';
  if (!isPlaceholder) {
    return configured;
  }
  return isLocalDevEnvironment() ? CLOUDFLARE_DEV_TEST_SECRET_KEY : '';
}

/**
 * Verifica obligatoriamente un token de Cloudflare Turnstile en servidor contra siteverify.
 */
export async function verifyTurnstileToken(token, remoteIp) {
  const secret = resolveTurnstileSecretKey();
  if (!secret) {
    console.error('[turnstile] TURNSTILE_SECRET_KEY no configurada en el servidor.');
    return {
      ok: false,
      status: 500,
      error: 'La verificación de seguridad no está disponible en este momento.',
    };
  }

  if (!token || typeof token !== 'string' || token.trim().length < 5) {
    return {
      ok: false,
      status: 400,
      error: 'Verificación de seguridad incompleta. Espera un segundo e intenta de nuevo.',
    };
  }

  const form = new URLSearchParams();
  form.set('secret', secret);
  form.set('response', token.trim());
  if (remoteIp && remoteIp !== 'unknown') {
    form.set('remoteip', remoteIp);
  }

  try {
    const verifyRes = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
    });

    if (!verifyRes.ok) {
      return {
        ok: false,
        status: 502,
        error: 'No pudimos contactar al servicio de verificación. Intenta de nuevo.',
      };
    }

    const verifyData = await verifyRes.json().catch(() => null);
    if (!verifyData?.success) {
      return {
        ok: false,
        status: 403,
        error: 'La verificación de seguridad expiró o falló. Intenta nuevamente.',
      };
    }

    return { ok: true };
  } catch (err) {
    console.error('[turnstile] Error verificando token:', err?.message);
    return {
      ok: false,
      status: 502,
      error: 'No pudimos completar la verificación de seguridad. Intenta nuevamente.',
    };
  }
}
