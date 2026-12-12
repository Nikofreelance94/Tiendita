import { sendJson } from '../../_lib/auth.js';
import { getQueryParam, requireOwnedStore } from '../../_lib/storeAccess.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_STATUS = new Set(['pending', 'confirmed', 'cancelled']);

function formatBogotaDate(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return `${y}-${m}-${d}`;
}

function getDefaultDateRange() {
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
  return {
    from: formatBogotaDate(weekAgo),
    to: formatBogotaDate(now),
  };
}

/**
 * Calcula si un pedido pendiente tiene conflicto de stock contra el inventario actual
 * consolidando productos sueltos + sabores elegidos en combos + tope de empaque.
 */
function evaluatePendingStockConflict(items, productsById, combosById) {
  const productDemand = new Map();
  const productNames = new Map();
  const comboDemand = new Map();
  const comboNames = new Map();

  for (const item of items) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    if (qty <= 0) continue;

    if (item.item_type === 'product' && item.product_id) {
      productDemand.set(item.product_id, (productDemand.get(item.product_id) || 0) + qty);
      productNames.set(item.product_id, item.item_name_snapshot);
    } else if (item.item_type === 'combo') {
      if (item.combo_id) {
        comboDemand.set(item.combo_id, (comboDemand.get(item.combo_id) || 0) + qty);
        comboNames.set(item.combo_id, item.item_name_snapshot);
      }
      const components = Array.isArray(item.selected_components) ? item.selected_components : [];
      for (const comp of components) {
        if (!comp?.product_id) continue;
        const needed = Math.max(0, Number(comp.quantity) || 0) * qty;
        if (needed <= 0) continue;
        productDemand.set(comp.product_id, (productDemand.get(comp.product_id) || 0) + needed);
        productNames.set(comp.product_id, comp.name || 'Producto');
      }
    }
  }

  const missingItems = [];

  for (const [productId, required] of productDemand.entries()) {
    const prod = productsById.get(productId);
    const available = prod ? Number(prod.stock_qty) || 0 : 0;
    const label = prod?.name || productNames.get(productId) || 'Producto';
    if (!prod || available < required) {
      missingItems.push({
        type: 'product',
        id: productId,
        name: label,
        required,
        available,
        shortage: Math.max(1, required - available),
      });
    }
  }

  for (const [comboId, required] of comboDemand.entries()) {
    const combo = combosById.get(comboId);
    const label = combo?.name || comboNames.get(comboId) || 'Combo';
    if (!combo) {
      missingItems.push({
        type: 'combo_package',
        id: comboId,
        name: `Empaque ${label}`,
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
        name: `Empaque ${label}`,
        required,
        available,
        shortage: Math.max(1, required - available),
      });
    }
  }

  return {
    has_stock_conflict: missingItems.length > 0,
    missing_items: missingItems,
  };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  try {
    const storeId = getQueryParam(req, 'storeId') || getQueryParam(req, 'store_id');
    const ctx = await requireOwnedStore(req, res, storeId);
    if (!ctx) return;

    const defaults = getDefaultDateRange();
    const rawFrom = getQueryParam(req, 'from');
    const rawTo = getQueryParam(req, 'to');
    const rawStatus = (getQueryParam(req, 'status') || '').trim().toLowerCase();

    const from = rawFrom && DATE_RE.test(rawFrom) ? rawFrom : defaults.from;
    const to = rawTo && DATE_RE.test(rawTo) ? rawTo : defaults.to;
    const statusFilter = VALID_STATUS.has(rawStatus) ? rawStatus : null;

    if (from > to) {
      return sendJson(res, 400, {
        error: 'La fecha inicial no puede ser mayor que la fecha final.',
      });
    }

    // Consultamos todos los pedidos del rango (en hora de Colombia), sus ítems, y el inventario actual
    const [allRangeOrders, allRangeItems, storeProducts, storeCombos] = await Promise.all([
      ctx.sql`
        SELECT
          id,
          store_id,
          order_code,
          customer_name,
          payment_method,
          total_cop,
          status,
          created_at,
          confirmed_at
        FROM orders
        WHERE store_id = ${ctx.store.id}
          AND (created_at AT TIME ZONE 'America/Bogota')::date >= ${from}::date
          AND (created_at AT TIME ZONE 'America/Bogota')::date <= ${to}::date
        ORDER BY created_at DESC
      `,
      ctx.sql`
        SELECT
          oi.id,
          oi.order_id,
          oi.item_type,
          oi.product_id,
          oi.combo_id,
          oi.item_name_snapshot,
          oi.quantity,
          oi.unit_price_cop,
          oi.selected_components
        FROM order_items oi
        INNER JOIN orders o ON o.id = oi.order_id
        WHERE o.store_id = ${ctx.store.id}
          AND (o.created_at AT TIME ZONE 'America/Bogota')::date >= ${from}::date
          AND (o.created_at AT TIME ZONE 'America/Bogota')::date <= ${to}::date
        ORDER BY oi.id ASC
      `,
      ctx.sql`
        SELECT id, name, stock_qty, is_active
        FROM products
        WHERE store_id = ${ctx.store.id}
      `,
      ctx.sql`
        SELECT id, name, package_stock_limit, is_active
        FROM combos
        WHERE store_id = ${ctx.store.id}
      `,
    ]);

    const itemsByOrder = new Map();
    for (const item of allRangeItems) {
      if (!itemsByOrder.has(item.order_id)) {
        itemsByOrder.set(item.order_id, []);
      }
      itemsByOrder.get(item.order_id).push(item);
    }

    const productsById = new Map(storeProducts.map((p) => [p.id, p]));
    const combosById = new Map(storeCombos.map((c) => [c.id, c]));

    // 1. Calcular KPIs operativos del periodo (sobre TODOS los pedidos del rango)
    const counts = { pending: 0, confirmed: 0, cancelled: 0 };
    let totalConfirmedCop = 0;
    const paymentMap = new Map();
    const packingMap = new Map(); // key (product_id || name) -> { product_id, name, loose_qty, combo_qty, total_qty }

    for (const order of allRangeOrders) {
      if (order.status === 'pending') counts.pending += 1;
      else if (order.status === 'confirmed') counts.confirmed += 1;
      else if (order.status === 'cancelled') counts.cancelled += 1;

      if (order.status !== 'confirmed') continue;

      const orderTotal = Number(order.total_cop) || 0;
      totalConfirmedCop += orderTotal;

      const pm = order.payment_method || 'Otro';
      const pmEntry = paymentMap.get(pm) || {
        payment_method: pm,
        orders_count: 0,
        total_cop: 0,
      };
      pmEntry.orders_count += 1;
      pmEntry.total_cop += orderTotal;
      paymentMap.set(pm, pmEntry);

      const orderItems = itemsByOrder.get(order.id) || [];
      for (const item of orderItems) {
        const qty = Math.max(0, Number(item.quantity) || 0);
        if (qty <= 0) continue;

        if (item.item_type === 'product') {
          const key = item.product_id || `name:${item.item_name_snapshot}`;
          const liveProd = item.product_id ? productsById.get(item.product_id) : null;
          const entry = packingMap.get(key) || {
            product_id: item.product_id || null,
            name: liveProd?.name || item.item_name_snapshot,
            loose_qty: 0,
            combo_qty: 0,
            total_qty: 0,
          };
          entry.loose_qty += qty;
          entry.total_qty += qty;
          packingMap.set(key, entry);
        } else if (item.item_type === 'combo') {
          const components = Array.isArray(item.selected_components)
            ? item.selected_components
            : [];
          for (const comp of components) {
            const compQty = Math.max(0, Number(comp?.quantity) || 0) * qty;
            if (compQty <= 0) continue;
            const key = comp.product_id || `name:${comp.name}`;
            const liveProd = comp.product_id ? productsById.get(comp.product_id) : null;
            const entry = packingMap.get(key) || {
              product_id: comp.product_id || null,
              name: liveProd?.name || comp.name || 'Sabor',
              loose_qty: 0,
              combo_qty: 0,
              total_qty: 0,
            };
            entry.combo_qty += compQty;
            entry.total_qty += compQty;
            packingMap.set(key, entry);
          }
        }
      }
    }

    const byPaymentMethod = Array.from(paymentMap.values()).sort(
      (a, b) => b.total_cop - a.total_cop
    );

    const packingSummary = Array.from(packingMap.values()).sort(
      (a, b) => b.total_qty - a.total_qty || a.name.localeCompare(b.name)
    );

    const unitsSoldRange = packingSummary.reduce((acc, row) => acc + row.total_qty, 0);
    const currentStockTotal = storeProducts.reduce(
      (acc, p) => acc + (p.is_active ? Math.max(0, Number(p.stock_qty) || 0) : 0),
      0
    );
    const sellThroughDenom = unitsSoldRange + currentStockTotal;
    const sellThroughPct =
      sellThroughDenom > 0
        ? Math.round((unitsSoldRange / sellThroughDenom) * 1000) / 10
        : 0;

    // 2. Hidratar lista de pedidos (aplicando filtro de status si se pidió)
    const filteredOrders = statusFilter
      ? allRangeOrders.filter((o) => o.status === statusFilter)
      : allRangeOrders;

    const hydratedOrders = filteredOrders.map((order) => {
      const items = itemsByOrder.get(order.id) || [];
      const conflict =
        order.status === 'pending'
          ? evaluatePendingStockConflict(items, productsById, combosById)
          : { has_stock_conflict: false, missing_items: [] };

      return {
        ...order,
        items,
        has_stock_conflict: conflict.has_stock_conflict,
        missing_items: conflict.missing_items,
      };
    });

    return sendJson(res, 200, {
      range: { from, to },
      kpis: {
        total_confirmed_cop: totalConfirmedCop,
        counts,
        by_payment_method: byPaymentMethod,
        packing_summary: packingSummary,
        sell_through_pct: sellThroughPct,
        units_sold_range: unitsSoldRange,
        current_stock_total: currentStockTotal,
      },
      orders: hydratedOrders,
    });
  } catch (err) {
    console.error('[orders/index] Error:', err);
    return sendJson(res, 500, { error: 'No se pudieron cargar los pedidos del periodo.' });
  }
}
