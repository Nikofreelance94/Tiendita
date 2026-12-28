const GOOGLE_SCRIPT_HOST = 'script.google.com';
const GOOGLE_ECHO_HOST = 'script.googleusercontent.com';
const GOOGLE_ACCOUNTS_HOST = 'accounts.google.com';
const REQUIRED_PATH_PREFIX = '/macros/s/';
const MAX_WEBHOOK_URL_LENGTH = 400;
const DEFAULT_WEBHOOK_TIMEOUT_MS = 4000;

/**
 * Validación estricta anti-SSRF para URLs de Google Apps Script.
 * Solo permite https://script.google.com/macros/s/<id>... sin credenciales ni puertos custom.
 */
export function validateGoogleSheetsWebhookUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  if (!clean) {
    return { valid: true, url: '' };
  }

  if (clean.length > MAX_WEBHOOK_URL_LENGTH || /[\s\r\n]/.test(clean)) {
    return {
      valid: false,
      error: 'La URL del webhook no es válida o excede el tamaño permitido.',
    };
  }

  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    return {
      valid: false,
      error: 'Ingresa una URL válida de Google Apps Script (https://script.google.com/macros/s/...).',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: 'El webhook debe usar protocolo HTTPS (https://script.google.com/macros/s/...).',
    };
  }

  if (parsed.hostname.toLowerCase() !== GOOGLE_SCRIPT_HOST) {
    return {
      valid: false,
      error: 'Solo se permiten webhooks oficiales de Google Apps Script (https://script.google.com/macros/s/...).',
    };
  }

  if (parsed.username || parsed.password || (parsed.port && parsed.port !== '443')) {
    return {
      valid: false,
      error: 'La URL del webhook contiene parámetros no permitidos.',
    };
  }

  if (
    !parsed.pathname.startsWith(REQUIRED_PATH_PREFIX) ||
    parsed.pathname.length <= REQUIRED_PATH_PREFIX.length + 5 ||
    parsed.pathname.includes('..') ||
    parsed.pathname.includes('\\')
  ) {
    return {
      valid: false,
      error: 'La URL debe corresponder a una implementación web de Google Apps Script (https://script.google.com/macros/s/...).',
    };
  }

  return { valid: true, url: parsed.toString() };
}

/**
 * Envía un POST JSON a un webhook validado de Google Apps Script con protección SSRF:
 * - Lista blanca estricta antes del fetch
 * - redirect: 'manual' (nunca sigue redirecciones arbitrarias)
 * - Timeout fijo de 4000 ms
 */
export async function postGoogleSheetsWebhook(rawUrl, payload, timeoutMs = DEFAULT_WEBHOOK_TIMEOUT_MS) {
  const check = validateGoogleSheetsWebhookUrl(rawUrl);
  if (!check.valid || !check.url) {
    return { ok: false, invalidUrl: true, error: check.error || 'URL de webhook inválida.' };
  }

  const res = await fetch(check.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify(payload),
  });

  if (res.status >= 200 && res.status < 300) {
    return { ok: true, status: res.status };
  }

  // Google Apps Script ejecuta doPost y responde 302 hacia script.googleusercontent.com/macros/echo
  if (res.status >= 300 && res.status < 400) {
    const location = String(res.headers.get('location') || '').trim();
    if (location) {
      try {
        const locUrl = new URL(location, check.url);
        const locHost = locUrl.hostname.toLowerCase();
        if (locHost === GOOGLE_ACCOUNTS_HOST) {
          return { ok: false, authRequired: true, status: res.status };
        }
        if (locUrl.protocol === 'https:' && locHost === GOOGLE_ECHO_HOST) {
          return { ok: true, status: res.status, redirectedToEcho: true };
        }
      } catch {
        // Location malformado -> rechazado
      }
    }
    return { ok: false, blockedRedirect: true, status: res.status };
  }

  return { ok: false, status: res.status };
}
