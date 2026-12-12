import { readJsonBody, sendJson } from '../../_lib/auth.js';
import { requireOwnedStore } from '../../_lib/storeAccess.js';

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

    const webhookUrl = String(body.webhook_url || '').trim();
    if (!webhookUrl.startsWith('https://script.google.com/')) {
      return sendJson(res, 400, {
        error: 'La URL debe empezar por https://script.google.com/ (Google Apps Script).',
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    try {
      const hookRes = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'follow',
        signal: controller.signal,
        body: JSON.stringify({ test: true }),
      });

      const finalUrl = String(hookRes.url || '');
      if (finalUrl.includes('accounts.google.com')) {
        return sendJson(res, 502, {
          error:
            'Google pidió iniciar sesión. En Apps Script cambia el acceso de la implementación web a "Cualquier persona".',
        });
      }

      if (!hookRes.ok) {
        return sendJson(res, 502, {
          error: `Google Apps Script respondió con código HTTP ${hookRes.status}. Revisa tu implementación web.`,
        });
      }

      return sendJson(res, 200, {
        ok: true,
        message: 'Conexión exitosa con Google Sheets. Recuerda pulsar "Guardar configuración" para dejarla activa.',
      });
    } catch (netErr) {
      return sendJson(res, 502, {
        error:
          netErr?.name === 'AbortError'
            ? 'Google Apps Script tardó más de 5 segundos en responder.'
            : 'No se pudo conectar con la URL de Google Apps Script.',
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    console.error('[orders/test-webhook] Error:', err);
    return sendJson(res, 500, { error: 'Error al probar el webhook.' });
  }
}
