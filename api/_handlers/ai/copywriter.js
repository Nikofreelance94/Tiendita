import { readJsonBody, sendJson } from '../../_lib/auth.js';
import { requireOwnedStore } from '../../_lib/storeAccess.js';
import { checkAndConsumeAiQuota, refundAiQuotaLog } from '../../_lib/aiQuota.js';
import { callGeminiJson, getGeminiConfig } from '../../_lib/gemini.js';

const GOALS = {
  lanzamiento: 'Lanzamiento / apertura de tanda disponible hoy',
  urgencia: 'Urgencia por últimas unidades disponibles en inventario',
  promo_combo: 'Promoción de combos armables o anchetas de regalo',
};

const CHANNELS = {
  whatsapp_estado: 'Estado de WhatsApp (muy breve, directo y fácil de leer en 3 segundos)',
  instagram_story: 'Historia de Instagram (visual, cercano, con llamado claro al enlace)',
  difusion_whatsapp: 'Mensaje de lista de difusión de WhatsApp (cálido, conversacional y claro)',
};

const copFormatter = new Intl.NumberFormat('es-CO', {
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});

function formatCOP(val) {
  return `$${copFormatter.format(Math.max(0, Math.round(Number(val) || 0)))}`;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  try {
    const body = await readJsonBody(req);
    const storeId = body.storeId || body.store_id;
    const ctx = await requireOwnedStore(req, res, storeId);
    if (!ctx) return;

    const goal = GOALS[body.goal] ? body.goal : 'lanzamiento';
    const channel = CHANNELS[body.channel] ? body.channel : 'whatsapp_estado';

    if (!getGeminiConfig().configured) {
      return sendJson(res, 500, {
        error:
          'GEMINI_API_KEY no está configurada en el servidor. Agrégala en .env.local (o Vercel) para generar textos con IA.',
      });
    }

    const quotaResult = await checkAndConsumeAiQuota(ctx.store.id, 'copy', req);
    if (!quotaResult.ok) {
      return sendJson(res, quotaResult.status, {
        error: quotaResult.error,
        ...(quotaResult.quota ? { quota: quotaResult.quota } : {}),
      });
    }

    // Consultar inventario real actual de productos activos y combos activos en Neon
    const [products, combos] = await Promise.all([
      ctx.sql`
        SELECT name, price_cop, stock_qty
        FROM products
        WHERE store_id = ${ctx.store.id} AND is_active = TRUE
        ORDER BY stock_qty ASC, sort_order ASC
      `,
      ctx.sql`
        SELECT name, base_price_cop, pick_count, fixed_items_text, package_stock_limit
        FROM combos
        WHERE store_id = ${ctx.store.id} AND is_active = TRUE
        ORDER BY sort_order ASC
      `,
    ]);

    const inStockProducts = products.filter((p) => p.stock_qty > 0);
    const lowStockProducts = inStockProducts.filter((p) => p.stock_qty <= 5);
    const storeUrl = `https://tiendita.vercel.app/${ctx.store.slug}`;

    const inventorySummary = [
      inStockProducts.length > 0
        ? 'Productos disponibles hoy: ' +
          inStockProducts
            .slice(0, 12)
            .map((p) => `${p.name} (${formatCOP(p.price_cop)}, stock: ${p.stock_qty} uds)`)
            .join('; ')
        : 'Sin productos individuales con stock en este momento.',
      lowStockProducts.length > 0
        ? 'Productos con pocas unidades (<=5): ' +
          lowStockProducts
            .slice(0, 6)
            .map((p) => `${p.name} (quedan solo ${p.stock_qty})`)
            .join('; ')
        : 'Ningún producto está en alerta crítica de últimas unidades.',
      combos.length > 0
        ? 'Combos armables: ' +
          combos
            .slice(0, 6)
            .map(
              (c) =>
                `${c.name} desde ${formatCOP(c.base_price_cop)} (elige ${c.pick_count}${c.fixed_items_text ? `, ${c.fixed_items_text}` : ''}${c.package_stock_limit !== null ? `, tope ${c.package_stock_limit} empaques` : ''})`
            )
            .join('; ')
        : 'Sin combos armables registrados.',
    ].join('\n');

    const responseSchema = {
      type: 'OBJECT',
      properties: {
        copies: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          minItems: 3,
          maxItems: 3,
          description: 'Exactamente 3 variaciones cortas, cálidas y naturales listas para publicar',
        },
      },
      required: ['copies'],
    };

    const systemPrompt =
      'Eres un redactor experto en ventas cercanas para emprendedores colombianos. ' +
      'Redacta textos cortos, cálidos y naturales en español de Colombia (sin sonar a bot, sin clichés exagerados ni exceso de emojis: máximo 1 o 2 emojis sobrios por texto). ' +
      'Usa SIEMPRE los datos reales de inventario y precios en pesos colombianos ($20.000, sin decimales). ' +
      `Cada una de las 3 variaciones DEBE incluir el enlace exacto ${storeUrl}.`;

    const userPrompt = [
      `Nombre de la tienda: ${ctx.store.name}`,
      `Enlace del catálogo: ${storeUrl}`,
      `Objetivo: ${GOALS[goal]}`,
      `Canal: ${CHANNELS[channel]}`,
      '',
      'Inventario real actual:',
      inventorySummary,
      '',
      'Genera exactamente 3 variaciones distintas (una más breve, una más cálida/descriptiva y una con llamado directo a pedir hoy).',
    ].join('\n');

    let aiResult;
    try {
      aiResult = await callGeminiJson({
        systemPrompt,
        userPrompt,
        responseSchema,
        temperature: 0.8,
      });
    } catch (aiErr) {
      await refundAiQuotaLog(quotaResult.logId);
      return sendJson(res, aiErr.httpStatus || 502, {
        error: aiErr.message || 'No se pudieron generar los textos con IA.',
      });
    }

    const rawCopies = Array.isArray(aiResult?.copies) ? aiResult.copies : [];
    const copies = rawCopies
      .map((txt) => {
        const clean = String(txt || '').trim();
        if (!clean) return '';
        return clean.includes(storeUrl) ? clean : `${clean}\n${storeUrl}`;
      })
      .filter(Boolean)
      .slice(0, 3);

    if (copies.length === 0) {
      await refundAiQuotaLog(quotaResult.logId);
      return sendJson(res, 502, {
        error: 'Gemini no devolvió variaciones de texto válidas. Intenta de nuevo.',
      });
    }

    return sendJson(res, 200, {
      copies,
      quota: {
        used: quotaResult.used,
        remaining: quotaResult.remaining,
        limit: quotaResult.limit,
      },
    });
  } catch (err) {
    console.error('[ai/copywriter] Error:', err);
    return sendJson(res, 500, { error: 'Error al generar textos con IA.' });
  }
}
