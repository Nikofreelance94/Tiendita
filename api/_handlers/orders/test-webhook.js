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

    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Bogota',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);

    try {
      const hookRes = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          event: 'order.test',
          store: { name: ctx.store.name, slug: ctx.store.slug },
          order_code: '#TD-TEST',
          total_cop: 20000,
          rows: [
            {
              Fecha: today,
              Codigo_Pedido: '#TD-TEST',
              Cliente: 'Prueba de conexión Tiendita',
              Sabor_Producto: 'Producto de prueba',
              Origen: 'Suelto',
              Unidades: 1,
              Ingreso_Atribuido_COP: 20000,
              Medio_Pago: 'Nequi',
            },
          ],
        }),
      });

      if (!hookRes.ok) {
        return sendJson(res, 502, {
          error: `Google Apps Script respondió con código HTTP ${hookRes.status}. Revisa que la implementación esté pública para "Cualquier persona".`,
        });
      }

      return sendJson(res, 200, {
        ok: true,
        message: 'Conexión exitosa. Enviamos una fila de prueba (#TD-TEST) a tu Google Sheet.',
      });
    } catch (netErr) {
      return sendJson(res, 502, {
        error:
          netErr?.name === 'AbortError'
            ? 'Google Apps Script tardó más de 4 segundos en responder.'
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
