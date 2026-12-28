import { readJsonBody, sendJson } from '../../_lib/auth.js';
import { requireOwnedStore } from '../../_lib/storeAccess.js';
import {
  postGoogleSheetsWebhook,
  validateGoogleSheetsWebhookUrl,
} from '../../_lib/webhookSecurity.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  try {
    const body = await readJsonBody(req);
    const storeId = body.store_id || body.storeId;
    const ctx = await requireOwnedStore(req, res, storeId);
    if (!ctx) return;

    const rawUrl = String(body.webhook_url || '').trim();
    const check = validateGoogleSheetsWebhookUrl(rawUrl);
    if (!check.valid || !check.url) {
      return sendJson(res, 400, {
        error:
          check.error ||
          'La URL debe empezar por https://script.google.com/macros/s/... (Google Apps Script).',
      });
    }

    try {
      const result = await postGoogleSheetsWebhook(check.url, { test: true }, 4000);

      if (result.authRequired) {
        return sendJson(res, 502, {
          error:
            'Google pidió iniciar sesión. En Apps Script cambia el acceso de la implementación web a "Cualquier persona".',
        });
      }

      if (result.blockedRedirect) {
        return sendJson(res, 502, {
          error:
            'La URL devolvió una redirección no reconocida. Verifica que sea una implementación web válida de Google Apps Script.',
        });
      }

      if (!result.ok) {
        return sendJson(res, 502, {
          error: `Google Apps Script respondió con código HTTP ${result.status}. Revisa tu implementación web.`,
        });
      }

      return sendJson(res, 200, {
        ok: true,
        message:
          'Conexión exitosa con Google Sheets. Recuerda pulsar "Guardar configuración" para dejarla activa.',
      });
    } catch (netErr) {
      return sendJson(res, 502, {
        error:
          netErr?.name === 'AbortError' || netErr?.name === 'TimeoutError'
            ? 'Google Apps Script tardó más de 4 segundos en responder.'
            : 'No se pudo conectar con la URL de Google Apps Script.',
      });
    }
  } catch (err) {
    console.error('[orders/test-webhook] Error:', err);
    return sendJson(res, 500, { error: 'Error al probar el webhook.' });
  }
}
