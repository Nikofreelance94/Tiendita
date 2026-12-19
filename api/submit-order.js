import { loadLocalEnv } from './_lib/env.js';
import { getDb } from './_lib/db.js';
import { readJsonBody, sendJson } from './_lib/auth.js';
import { normalizeSlug } from './_lib/reservedSlugs.js';
import { isUuid } from './_lib/storeAccess.js';

// Rate limit en memoria por IP: máx 10 pedidos cada 10 minutos
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 10;
const ipHits = new Map();

// Clave secreta de prueba oficial de Cloudflare Turnstile (solo desarrollo en localhost)
const CLOUDFLARE_DEV_TEST_SECRET_KEY = '1x0000000000000000000000000000000AA';

const copFormatter = new Intl.NumberFormat('es-CO', {
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});

function formatCOP(amount) {
  return `$${copFormatter.format(Math.max(0, Math.round(Number(amount) || 0)))}`;
}

function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(ip) {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  // Limpieza preventiva si el mapa crece demasiado
  if (ipHits.size > 2000) {
    for (const [key, timestamps] of ipHits.entries()) {
      const fresh = timestamps.filter((t) => t > windowStart);
      if (fresh.length === 0) ipHits.delete(key);
      else ipHits.set(key, fresh);
    }
  }

  const prev = (ipHits.get(ip) || []).filter((t) => t > windowStart);
  if (prev.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipHits.set(ip, prev);
    return { allowed: false, remaining: 0 };
  }

  prev.push(now);
  ipHits.set(ip, prev);
  return { allowed: true, remaining: RATE_LIMIT_MAX_REQUESTS - prev.length };
}

function resolveTurnstileSecretKey() {
  const configured = String(process.env.TURNSTILE_SECRET_KEY || '').trim();
  const isPlaceholder = !configured || configured === '0x4...';
  if (!isPlaceholder) return configured;

  const isLocalDev =
    process.env.VERCEL_ENV !== 'production' &&
    process.env.VERCEL_ENV !== 'preview' &&
    (process.env.APP_URL || 'http://localhost:3000').startsWith('http://localhost');

  return isLocalDev ? CLOUDFLARE_DEV_TEST_SECRET_KEY : '';
}

async function verifyTurnstileToken(token, remoteIp) {
  const secret = resolveTurnstileSecretKey();
  if (!secret) {
    return {
      ok: false,
      status: 500,
      error: 'TURNSTILE_SECRET_KEY no está configurada en el servidor.',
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

  const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });

  if (!verifyRes.ok) {
    return {
      ok: false,
      status: 502,
      error: 'No pudimos contactar al servicio de verificación. Intenta de nuevo.',
    };
  }

  const verifyData = await verifyRes.json();
  if (!verifyData?.success) {
    return {
      ok: false,
      status: 403,
      error: 'La verificación de seguridad expiró o falló. Intenta nuevamente.',
    };
  }

  return { ok: true };
}

function buildWhatsAppMessage({ storeName, orderCode, customerName, paymentMethod, lines, totalCop }) {
  const out = [`¡Hola ${storeName}! Soy ${customerName} y quiero:`];

  for (const line of lines) {
    const lineTotal = line.unit_price_cop * line.quantity;
    out.push(`• ${line.quantity}x ${line.item_name_snapshot} (${formatCOP(lineTotal)})`);

    if (
      line.item_type === 'combo' &&
      Array.isArray(line.selected_components) &&
      line.selected_components.length > 0
    ) {
      const itemsSummary = line.selected_components
        .map((comp) => {
          let priceNote = '';
          if (comp.pricing_mode === 'dynamic') {
            priceNote = ` ${formatCOP(comp.price_cop)} c/u`;
          } else if (comp.surcharge_cop > 0) {
            priceNote = ` +${formatCOP(comp.surcharge_cop)} c/u`;
          }
          return `${comp.quantity}x ${comp.name}${priceNote}`;
        })
        .join(', ');
      out.push(`  (Incluye: ${itemsSummary})`);
    }
  }

  out.push('');
  out.push(`Total productos: ${formatCOP(totalCop)}`);
  out.push(`Pagaré con ${paymentMethod}.`);
  out.push(`(Pedido ${orderCode} · Quedo atento para coordinar la entrega)`);

  return out.join('\n');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  try {
    loadLocalEnv();
    const body = await readJsonBody(req);

    // 1. Protección Honeypot: si trae texto, rechazar silenciosamente sin tocar la BD
    const honeypotVal = body.website ?? body.honeypot ?? body.hp_field ?? '';
    if (String(honeypotVal).trim().length > 0) {
      return sendJson(res, 200, {
        ok: true,
        order_code: '#TD-000',
        total_cop: 0,
        whatsapp_text: '',
        whatsapp_url: '',
      });
    }

    // 2. Rate Limit en memoria por IP (máx 10 pedidos cada 10 minutos)
    const clientIp = getClientIp(req);
    const rate = checkRateLimit(clientIp);
    if (!rate.allowed) {
      return sendJson(res, 429, {
        error: 'Has enviado muchos pedidos en pocos minutos. Espera unos minutos e intenta de nuevo.',
      });
    }

    // 3. Validación Cloudflare Turnstile
    const turnstileCheck = await verifyTurnstileToken(body.turnstile_token, clientIp);
    if (!turnstileCheck.ok) {
      return sendJson(res, turnstileCheck.status, { error: turnstileCheck.error });
    }

    // 4. Validación básica de payload (jamás recibir ni guardar teléfono o dirección)
    const slug = normalizeSlug(body.slug || '');
    if (!slug) {
      return sendJson(res, 400, { error: 'Falta identificar la tienda.' });
    }

    const customerName = String(body.customer_name || '').trim();
    if (customerName.length < 2 || customerName.length > 80) {
      return sendJson(res, 400, {
        error: 'Escribe tu nombre (entre 2 y 80 caracteres) para identificar el pedido.',
      });
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 50) {
      return sendJson(res, 400, {
        error: 'Tu carrito está vacío o supera el límite de líneas permitidas.',
      });
    }

    const sql = getDb();

    const stores = await sql`
      SELECT id, name, slug, whatsapp_number, payment_methods
      FROM stores
      WHERE slug = ${slug} AND is_active = TRUE
      LIMIT 1
    `;

    if (!stores.length) {
      return sendJson(res, 404, { error: 'Esta tienda no existe o está inactiva.' });
    }

    const store = stores[0];
    const allowedPayments = Array.isArray(store.payment_methods) ? store.payment_methods : [];
    const requestedPayment = String(body.payment_method || '').trim();
    const matchedPayment = allowedPayments.find(
      (m) => String(m).trim().toLowerCase() === requestedPayment.toLowerCase()
    );

    if (!matchedPayment) {
      return sendJson(res, 400, {
        error: 'Selecciona un medio de pago válido de esta tienda.',
      });
    }

    // 5. Consultar precios reales, recargos y stock en Neon (NUNCA confiar en totales del cliente)
    const [productsRows, combosRows, eligibleRows] = await Promise.all([
      sql`
        SELECT id, name, price_cop, stock_qty
        FROM products
        WHERE store_id = ${store.id} AND is_active = TRUE
      `,
      sql`
        SELECT id, name, pricing_mode, base_price_cop, discount_cop, discount_pct, pick_count, package_stock_limit
        FROM combos
        WHERE store_id = ${store.id} AND is_active = TRUE
      `,
      sql`
        SELECT cep.combo_id, cep.product_id, cep.surcharge_cop
        FROM combo_eligible_products cep
        INNER JOIN combos c ON c.id = cep.combo_id
        WHERE c.store_id = ${store.id} AND c.is_active = TRUE
      `,
    ]);

    const productsById = new Map(productsRows.map((p) => [p.id, p]));
    const combosById = new Map(combosRows.map((c) => [c.id, c]));
    const eligibleByCombo = new Map();
    for (const row of eligibleRows) {
      if (!eligibleByCombo.has(row.combo_id)) {
        eligibleByCombo.set(row.combo_id, new Map());
      }
      eligibleByCombo.get(row.combo_id).set(row.product_id, row.surcharge_cop);
    }

    const productDemand = new Map(); // product_id -> total units across products + combos
    const comboDemand = new Map(); // combo_id -> total packages across cart lines
    const verifiedLines = [];
    let totalCop = 0;

    for (const rawItem of rawItems) {
      const itemType = rawItem?.item_type;
      const quantity = Number(rawItem?.quantity);

      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
        return sendJson(res, 400, {
          error: 'Cantidad inválida en uno de los ítems del carrito.',
        });
      }

      if (itemType === 'product') {
        const productId = String(rawItem.product_id || '').trim();
        if (!isUuid(productId) || !productsById.has(productId)) {
          return sendJson(res, 400, {
            error: 'Uno de los productos ya no está disponible en esta tienda.',
          });
        }

        const prod = productsById.get(productId);
        productDemand.set(productId, (productDemand.get(productId) || 0) + quantity);

        verifiedLines.push({
          item_type: 'product',
          product_id: prod.id,
          combo_id: null,
          item_name_snapshot: prod.name,
          quantity,
          unit_price_cop: prod.price_cop,
          selected_components: [],
        });

        totalCop += prod.price_cop * quantity;
      } else if (itemType === 'combo') {
        const comboId = String(rawItem.combo_id || '').trim();
        if (!isUuid(comboId) || !combosById.has(comboId)) {
          return sendJson(res, 400, {
            error: 'Uno de los combos ya no está disponible en esta tienda.',
          });
        }

        const combo = combosById.get(comboId);
        const eligibleMap = eligibleByCombo.get(comboId) || new Map();
        const rawComponents = Array.isArray(rawItem.selected_components)
          ? rawItem.selected_components
          : [];

        const groupedComponents = new Map();
        let totalPicked = 0;

        for (const comp of rawComponents) {
          const compProdId = String(comp?.product_id || '').trim();
          const compQty = Number(comp?.quantity);
          if (!Number.isInteger(compQty) || compQty < 1) {
            return sendJson(res, 400, {
              error: `Cantidad inválida de producto dentro de "${combo.name}".`,
            });
          }
          if (!eligibleMap.has(compProdId) || !productsById.has(compProdId)) {
            return sendJson(res, 400, {
              error: `Uno de los productos elegidos ya no aplica para "${combo.name}".`,
            });
          }
          groupedComponents.set(compProdId, (groupedComponents.get(compProdId) || 0) + compQty);
          totalPicked += compQty;
        }

        if (totalPicked !== combo.pick_count) {
          return sendJson(res, 400, {
            error: `El combo "${combo.name}" requiere elegir exactamente ${combo.pick_count} ${combo.pick_count === 1 ? 'producto' : 'productos'}.`,
          });
        }

        comboDemand.set(comboId, (comboDemand.get(comboId) || 0) + quantity);

        const pricingMode = combo.pricing_mode === 'dynamic' ? 'dynamic' : 'fixed';
        let surchargeTotalPerCombo = 0;
        let productsSumPerCombo = 0;
        const selectedComponentsSnapshot = [];

        for (const [compProdId, compQty] of groupedComponents.entries()) {
          const prod = productsById.get(compProdId);
          const surchargeCop = pricingMode === 'fixed' ? eligibleMap.get(compProdId) || 0 : 0;

          productDemand.set(
            compProdId,
            (productDemand.get(compProdId) || 0) + compQty * quantity
          );

          surchargeTotalPerCombo += surchargeCop * compQty;
          productsSumPerCombo += prod.price_cop * compQty;
          selectedComponentsSnapshot.push({
            product_id: compProdId,
            name: prod.name,
            quantity: compQty,
            price_cop: prod.price_cop,
            surcharge_cop: surchargeCop,
            pricing_mode: pricingMode,
          });
        }

        const discountPct =
          pricingMode === 'dynamic'
            ? Math.min(100, Math.max(0, Math.round(Number(combo.discount_pct) || 0)))
            : 0;
        const grossSubtotal = combo.base_price_cop + productsSumPerCombo;
        const discountCop = Math.round(grossSubtotal * (discountPct / 100));
        const unitPriceCop =
          pricingMode === 'dynamic'
            ? Math.max(0, grossSubtotal - discountCop)
            : combo.base_price_cop + surchargeTotalPerCombo;

        verifiedLines.push({
          item_type: 'combo',
          product_id: null,
          combo_id: combo.id,
          item_name_snapshot: combo.name,
          quantity,
          unit_price_cop: unitPriceCop,
          selected_components: selectedComponentsSnapshot,
        });

        totalCop += unitPriceCop * quantity;
      } else {
        return sendJson(res, 400, { error: 'Tipo de ítem de carrito inválido.' });
      }
    }

    // 6. Verificar stock disponible sin descontarlo (descuento es manual en Fase 4)
    for (const [productId, needed] of productDemand.entries()) {
      const prod = productsById.get(productId);
      if (needed > prod.stock_qty) {
        return sendJson(res, 409, {
          error:
            prod.stock_qty === 0
              ? `"${prod.name}" está agotado en este momento.`
              : `Solo quedan ${prod.stock_qty} unidades de "${prod.name}" (pediste ${needed}). Ajusta tu carrito.`,
        });
      }
    }

    for (const [comboId, needed] of comboDemand.entries()) {
      const combo = combosById.get(comboId);
      if (
        combo.package_stock_limit !== null &&
        combo.package_stock_limit !== undefined &&
        needed > combo.package_stock_limit
      ) {
        return sendJson(res, 409, {
          error:
            combo.package_stock_limit === 0
              ? `Empaques agotados para "${combo.name}".`
              : `Solo quedan ${combo.package_stock_limit} empaques disponibles de "${combo.name}".`,
        });
      }
    }

    // 7. Incrementar atómicamente stores.order_seq y crear el código #TD-001
    const seqRows = await sql`
      UPDATE stores
      SET order_seq = order_seq + 1
      WHERE id = ${store.id}
      RETURNING order_seq
    `;
    const nextSeq = seqRows[0].order_seq;
    const orderCode = `#TD-${String(nextSeq).padStart(3, '0')}`;

    // 8. Insertar pedido pendiente (solo customer_name, payment_method, total_cop) y sus order_items
    const insertedOrders = await sql`
      INSERT INTO orders (
        store_id,
        order_code,
        customer_name,
        payment_method,
        total_cop,
        status
      )
      VALUES (
        ${store.id},
        ${orderCode},
        ${customerName},
        ${matchedPayment},
        ${totalCop},
        'pending'
      )
      RETURNING id
    `;
    const orderId = insertedOrders[0].id;

    for (const line of verifiedLines) {
      await sql`
        INSERT INTO order_items (
          order_id,
          item_type,
          product_id,
          combo_id,
          item_name_snapshot,
          quantity,
          unit_price_cop,
          selected_components
        )
        VALUES (
          ${orderId},
          ${line.item_type},
          ${line.product_id},
          ${line.combo_id},
          ${line.item_name_snapshot},
          ${line.quantity},
          ${line.unit_price_cop},
          ${JSON.stringify(line.selected_components)}::jsonb
        )
      `;
    }

    // 9. Formatear mensaje y enlace de WhatsApp (+57)
    const whatsappText = buildWhatsAppMessage({
      storeName: store.name,
      orderCode,
      customerName,
      paymentMethod: matchedPayment,
      lines: verifiedLines,
      totalCop,
    });

    const cleanWa = String(store.whatsapp_number || '').replace(/\D/g, '');
    const waDigits = cleanWa.startsWith('57') && cleanWa.length === 12 ? cleanWa : `57${cleanWa}`;
    const whatsappUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(whatsappText)}`;

    return sendJson(res, 201, {
      order_code: orderCode,
      total_cop: totalCop,
      whatsapp_text: whatsappText,
      whatsapp_url: whatsappUrl,
    });
  } catch (err) {
    console.error('[submit-order] Error:', err);
    return sendJson(res, 500, {
      error: 'No pudimos registrar tu pedido en este momento. Intenta nuevamente.',
    });
  }
}
