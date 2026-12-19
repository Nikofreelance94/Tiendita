import { withTransaction } from '../../_lib/db.js';
import { readJsonBody, sendJson } from '../../_lib/auth.js';
import { isUuid, requireOwnedStore } from '../../_lib/storeAccess.js';
import { buildSkuBreakdownRows } from '../../_lib/skuBreakdown.js';

/**
 * Envío asíncrono opcional a Google Apps Script (solo URLs https://script.google.com/)
 * con timeout de 4 segundos y try/catch para jamás trabar la confirmación del pedido.
 */
async function dispatchOrderConfirmedWebhook({ webhookUrl, store, order, items }) {
  const cleanUrl = String(webhookUrl || '').trim();
  if (!cleanUrl.startsWith('https://script.google.com/')) return;

  const rows = buildSkuBreakdownRows({ order, items });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);

  try {
    await fetch(cleanUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      signal: controller.signal,
      body: JSON.stringify({
        event: 'order.confirmed',
        store: { name: store.name, slug: store.slug },
        order_code: order.order_code,
        total_cop: order.total_cop,
        rows,
      }),
    });
  } catch (err) {
    console.warn('[orders/confirm] Webhook Google Sheets omitido/timeout:', err?.message);
  } finally {
    clearTimeout(timer);
  }
}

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

    const txOutcome = await withTransaction(async (client) => {
      // 1. Bloquear la fila del pedido con FOR UPDATE
      const orderRes = await client.query(
        `SELECT id, store_id, order_code, customer_name, payment_method, total_cop, status, created_at
         FROM orders
         WHERE id = $1 AND store_id = $2
         FOR UPDATE`,
        [orderId, ctx.store.id]
      );

      if (orderRes.rows.length === 0) {
        const err = new Error('Pedido no encontrado.');
        err.httpStatus = 404;
        throw err;
      }

      const order = orderRes.rows[0];
      if (order.status !== 'pending') {
        const err = new Error(
          order.status === 'confirmed'
            ? `El pedido ${order.order_code} ya fue confirmado anteriormente.`
            : `El pedido ${order.order_code} ya está cancelado.`
        );
        err.httpStatus = 409;
        throw err;
      }

      // 2. Leer todos los ítems del pedido
      const itemsRes = await client.query(
        `SELECT id, item_type, product_id, combo_id, item_name_snapshot, quantity, unit_price_cop, selected_components
         FROM order_items
         WHERE order_id = $1
         ORDER BY id ASC`,
        [orderId]
      );
      const items = itemsRes.rows;

      // 3. Consolidar demanda exacta de productos sueltos + productos en combos + empaques de combos
      const productDemand = new Map();
      const productFallbackNames = new Map();
      const comboDemand = new Map();
      const comboFallbackNames = new Map();

      for (const item of items) {
        const qty = Math.max(0, Number(item.quantity) || 0);
        if (qty <= 0) continue;

        if (item.item_type === 'product' && item.product_id) {
          productDemand.set(item.product_id, (productDemand.get(item.product_id) || 0) + qty);
          productFallbackNames.set(item.product_id, item.item_name_snapshot);
        } else if (item.item_type === 'combo') {
          if (item.combo_id) {
            comboDemand.set(item.combo_id, (comboDemand.get(item.combo_id) || 0) + qty);
            comboFallbackNames.set(item.combo_id, item.item_name_snapshot);
          }
          const components = Array.isArray(item.selected_components)
            ? item.selected_components
            : [];
          for (const comp of components) {
            if (!comp?.product_id) continue;
            const compUnits = Math.max(0, Number(comp.quantity) || 0) * qty;
            if (compUnits <= 0) continue;
            productDemand.set(
              comp.product_id,
              (productDemand.get(comp.product_id) || 0) + compUnits
            );
            productFallbackNames.set(comp.product_id, comp.name || 'Producto');
          }
        }
      }

      const productIds = Array.from(productDemand.keys()).sort();
      const comboIds = Array.from(comboDemand.keys()).sort();

      // 4. Bloquear filas de productos y combos en orden determinista (evita deadlocks)
      const lockedProducts = new Map();
      if (productIds.length > 0) {
        const prodRes = await client.query(
          `SELECT id, name, stock_qty
           FROM products
           WHERE store_id = $1 AND id = ANY($2::uuid[])
           ORDER BY id ASC
           FOR UPDATE`,
          [ctx.store.id, productIds]
        );
        for (const row of prodRes.rows) {
          lockedProducts.set(row.id, row);
        }
      }

      const lockedCombos = new Map();
      if (comboIds.length > 0) {
        const comboRes = await client.query(
          `SELECT id, name, package_stock_limit
           FROM combos
           WHERE store_id = $1 AND id = ANY($2::uuid[])
           ORDER BY id ASC
           FOR UPDATE`,
          [ctx.store.id, comboIds]
        );
        for (const row of comboRes.rows) {
          lockedCombos.set(row.id, row);
        }
      }

      // 5. Bloqueo estricto: verificar si falta cualquier producto o empaque antes de descontar
      const missingItems = [];

      for (const productId of productIds) {
        const required = productDemand.get(productId);
        const prod = lockedProducts.get(productId);
        const available = prod ? Number(prod.stock_qty) || 0 : 0;
        if (!prod || available < required) {
          missingItems.push({
            type: 'product',
            id: productId,
            name: prod?.name || productFallbackNames.get(productId) || 'Producto',
            required,
            available,
            shortage: Math.max(1, required - available),
          });
        }
      }

      for (const comboId of comboIds) {
        const required = comboDemand.get(comboId);
        const combo = lockedCombos.get(comboId);
        if (!combo) {
          missingItems.push({
            type: 'combo_package',
            id: comboId,
            name: `Empaque ${comboFallbackNames.get(comboId) || 'Combo'}`,
            required,
            available: 0,
            shortage: required,
          });
        } else if (
          combo.package_stock_limit !== null &&
          combo.package_stock_limit !== undefined &&
          Number(combo.package_stock_limit) < required
        ) {
          const available = Number(combo.package_stock_limit) || 0;
          missingItems.push({
            type: 'combo_package',
            id: comboId,
            name: `Empaque ${combo.name}`,
            required,
            available,
            shortage: Math.max(1, required - available),
          });
        }
      }

      if (missingItems.length > 0) {
        const err = new Error(
          'Stock insuficiente para confirmar este pedido. No se realizó ningún descuento.'
        );
        err.httpStatus = 409;
        err.code = 'INSUFFICIENT_STOCK';
        err.missingItems = missingItems;
        throw err;
      }

      // 6. Todo alcanza: descontar products.stock_qty y combos.package_stock_limit
      for (const productId of productIds) {
        const qty = productDemand.get(productId);
        await client.query(
          `UPDATE products
           SET stock_qty = stock_qty - $1
           WHERE id = $2 AND store_id = $3`,
          [qty, productId, ctx.store.id]
        );
      }

      for (const comboId of comboIds) {
        const combo = lockedCombos.get(comboId);
        if (combo.package_stock_limit !== null && combo.package_stock_limit !== undefined) {
          const qty = comboDemand.get(comboId);
          await client.query(
            `UPDATE combos
             SET package_stock_limit = package_stock_limit - $1
             WHERE id = $2 AND store_id = $3`,
            [qty, comboId, ctx.store.id]
          );
        }
      }

      // 7. Marcar pedido como confirmed con confirmed_at = NOW()
      const updatedOrderRes = await client.query(
        `UPDATE orders
         SET status = 'confirmed', confirmed_at = NOW()
         WHERE id = $1 AND store_id = $2
         RETURNING id, store_id, order_code, customer_name, payment_method, total_cop, status, created_at, confirmed_at`,
        [orderId, ctx.store.id]
      );

      const storeWebhookRes = await client.query(
        `SELECT webhook_url FROM stores WHERE id = $1 LIMIT 1`,
        [ctx.store.id]
      );

      return {
        order: updatedOrderRes.rows[0],
        items,
        webhookUrl: storeWebhookRes.rows[0]?.webhook_url || '',
      };
    });

    // Envío protegido con try/catch + timeout de 4s (await necesario en Vercel Serverless
    // para que el contenedor no se congele antes de entregar las filas a Google Sheets)
    if (txOutcome.webhookUrl) {
      await dispatchOrderConfirmedWebhook({
        webhookUrl: txOutcome.webhookUrl,
        store: ctx.store,
        order: txOutcome.order,
        items: txOutcome.items,
      });
    }

    return sendJson(res, 200, {
      ok: true,
      order: txOutcome.order,
    });
  } catch (err) {
    if (err?.httpStatus) {
      return sendJson(res, err.httpStatus, {
        error: err.message,
        ...(err.code ? { code: err.code } : {}),
        ...(err.missingItems ? { missing_items: err.missingItems } : {}),
      });
    }
    console.error('[orders/confirm] Error:', err);
    return sendJson(res, 500, { error: 'No se pudo confirmar el pedido en este momento.' });
  }
}
