import { readJsonBody, sendJson } from '../../_lib/auth.js';
import { isUuid, requireOwnedStore } from '../../_lib/storeAccess.js';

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

    const orderId = String(body.order_id || body.id || '').trim();
    if (!isUuid(orderId)) {
      return sendJson(res, 400, { error: 'Identificador de pedido inválido.' });
    }

    // Marca como cancelled únicamente si está pending (jamás altera inventario)
    const updated = await ctx.sql`
      UPDATE orders
      SET status = 'cancelled'
      WHERE id = ${orderId}
        AND store_id = ${ctx.store.id}
        AND status = 'pending'
      RETURNING id, store_id, order_code, customer_name, payment_method, total_cop, status, created_at, confirmed_at
    `;

    if (updated.length > 0) {
      return sendJson(res, 200, { ok: true, order: updated[0] });
    }

    const existing = await ctx.sql`
      SELECT id, order_code, status
      FROM orders
      WHERE id = ${orderId} AND store_id = ${ctx.store.id}
      LIMIT 1
    `;

    if (!existing.length) {
      return sendJson(res, 404, { error: 'Pedido no encontrado.' });
    }

    return sendJson(res, 409, {
      error:
        existing[0].status === 'confirmed'
          ? `El pedido ${existing[0].order_code} ya fue confirmado y no puede cancelarse.`
          : `El pedido ${existing[0].order_code} ya estaba cancelado.`,
    });
  } catch (err) {
    console.error('[orders/cancel] Error:', err);
    return sendJson(res, 500, { error: 'No se pudo cancelar el pedido.' });
  }
}
