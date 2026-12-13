import { readJsonBody, sendJson } from '../../_lib/auth.js';
import { requireOwnedStore } from '../../_lib/storeAccess.js';
import { checkAndConsumeAiQuota, refundAiQuotaLog } from '../../_lib/aiQuota.js';
import { callGeminiJson, getGeminiConfig } from '../../_lib/gemini.js';

const GOALS = {
  lanzamiento: 'Lanzamiento / apertura de tanda disponible',
  urgencia: 'Urgencia por últimas unidades disponibles en inventario',
  promo_combo: 'Promoción de combos armables o anchetas de regalo',
};

const PUBLIC_ORIGIN = 'https://tiendita.nikofreelance.app';

const copFormatter = new Intl.NumberFormat('es-CO', {
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});

function formatCOP(val) {
  return `$${copFormatter.format(Math.max(0, Math.round(Number(val) || 0)))}`;
}

function ensureStoreUrl(text, storeUrl) {
  const clean = String(text || '').trim();
  if (!clean) return '';
  return clean.includes(storeUrl) ? clean : `${clean}\n${storeUrl}`;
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
        SELECT name, pricing_mode, base_price_cop, discount_cop, pick_count, fixed_items_text, package_stock_limit
        FROM combos
        WHERE store_id = ${ctx.store.id} AND is_active = TRUE
        ORDER BY sort_order ASC
      `,
    ]);

    const inStockProducts = products.filter((p) => p.stock_qty > 0);
    const lowStockProducts = inStockProducts.filter((p) => p.stock_qty <= 5);
    const storeUrl = `${PUBLIC_ORIGIN}/${ctx.store.slug}`;

    const inventorySummary = [
      inStockProducts.length > 0
        ? 'Productos disponibles: ' +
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
            .map((c) => {
              const priceDesc =
                c.pricing_mode === 'dynamic'
                  ? `suma dinámica${c.discount_cop > 0 ? ` con ${formatCOP(c.discount_cop)} de descuento` : ''}`
                  : `desde ${formatCOP(c.base_price_cop)}`;
              return `${c.name} (${priceDesc}, elige ${c.pick_count}${c.fixed_items_text ? `, ${c.fixed_items_text}` : ''}${c.package_stock_limit !== null ? `, tope ${c.package_stock_limit} empaques` : ''})`;
            })
            .join('; ')
        : 'Sin combos armables registrados.',
    ].join('\n');

    const responseSchema = {
      type: 'OBJECT',
      properties: {
        whatsapp_estado: {
          type: 'STRING',
          description: '1 texto muy breve, directo y fácil de leer en 3 segundos para Estado de WhatsApp.',
        },
        instagram_story: {
          type: 'STRING',
          description: '1 texto visual, cercano y con llamado claro al enlace para Historia de Instagram.',
        },
        difusion_whatsapp: {
          type: 'STRING',
          description: '1 mensaje cercano, conversacional y listo para reenviar en lista de difusión de WhatsApp.',
        },
      },
      required: ['whatsapp_estado', 'instagram_story', 'difusion_whatsapp'],
    };

    const systemPrompt =
      'Eres un redactor experto en ventas cercanas para emprendedores colombianos. ' +
      'Redacta textos cortos, cálidos y naturales en español de Colombia (sin sonar a bot, sin clichés exagerados ni exceso de emojis: máximo 1 o 2 emojis sobrios por texto). ' +
      'Usa SIEMPRE los datos reales de inventario y precios en pesos colombianos ($20.000, sin decimales). ' +
      `CADA UNO de los 3 textos DEBE incluir el enlace exacto ${storeUrl}.`;

    const userPrompt = [
      `Nombre de la tienda: ${ctx.store.name}`,
      `Enlace del catálogo: ${storeUrl}`,
      `Objetivo: ${GOALS[goal]}`,
      '',
      'Inventario real actual:',
      inventorySummary,
      '',
      'Genera exactamente 1 texto optimizado para cada uno de estos 3 canales:',
      '1. whatsapp_estado: Estado de WhatsApp (muy breve y directo).',
      '2. instagram_story: Historia de Instagram (visual y con llamado al enlace).',
      '3. difusion_whatsapp: Lista de difusión / mensaje de WhatsApp (cercano y listo para reenviar).',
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

    const channels = {
      whatsapp_estado: ensureStoreUrl(aiResult?.whatsapp_estado, storeUrl),
      instagram_story: ensureStoreUrl(aiResult?.instagram_story, storeUrl),
      difusion_whatsapp: ensureStoreUrl(aiResult?.difusion_whatsapp, storeUrl),
    };

    if (!channels.whatsapp_estado || !channels.instagram_story || !channels.difusion_whatsapp) {
      await refundAiQuotaLog(quotaResult.logId);
      return sendJson(res, 502, {
        error: 'Gemini no devolvió los 3 canales completos. Intenta de nuevo.',
      });
    }

    return sendJson(res, 200, {
      channels,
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
