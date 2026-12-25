import { loadLocalEnv } from '../_lib/env.js';
import { getDb } from '../_lib/db.js';
import { sendJson } from '../_lib/auth.js';
import { normalizeSlug } from '../_lib/reservedSlugs.js';

// Clave pública de prueba oficial de Cloudflare Turnstile (solo para desarrollo en localhost)
const CLOUDFLARE_DEV_TEST_SITE_KEY = '1x00000000000000000000AA';

function resolvePublicTurnstileSiteKey() {
  const configured = String(process.env.TURNSTILE_SITE_KEY || '').trim();
  const isPlaceholder = !configured || configured === '0x4...';

  if (!isPlaceholder) {
    return configured;
  }

  const isLocalDev =
    process.env.VERCEL_ENV !== 'production' &&
    process.env.VERCEL_ENV !== 'preview' &&
    (process.env.APP_URL || 'http://localhost:3000').startsWith('http://localhost');

  return isLocalDev ? CLOUDFLARE_DEV_TEST_SITE_KEY : '';
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  try {
    loadLocalEnv();
    const url = new URL(req.url, 'http://localhost');
    const rawSlug = url.searchParams.get('slug') || '';
    const slug = normalizeSlug(rawSlug);

    if (!slug) {
      return sendJson(res, 404, {
        error: 'Tienda no encontrada.',
        code: 'STORE_NOT_FOUND',
      });
    }

    const sql = getDb();

    // Selecciona ÚNICAMENTE campos públicos de tiendas activas (jamás owner_id, email, webhook_url ni orders)
    const stores = await sql`
      SELECT
        id,
        name,
        slug,
        whatsapp_number,
        banner_text,
        payment_methods,
        brand_theme
      FROM stores
      WHERE slug = ${slug} AND is_active = TRUE
      LIMIT 1
    `;

    if (!stores.length) {
      return sendJson(res, 404, {
        error: 'Esta tienda no existe o se encuentra temporalmente inactiva.',
        code: 'STORE_NOT_FOUND',
      });
    }

    const storeRow = stores[0];

    const [sections, products, combos, eligibleRows] = await Promise.all([
      sql`
        SELECT id, name, sort_order
        FROM sections
        WHERE store_id = ${storeRow.id} AND is_active = TRUE
        ORDER BY sort_order ASC, name ASC
      `,
      sql`
        SELECT
          id,
          section_id,
          name,
          description,
          price_cop,
          stock_qty,
          image_url,
          sort_order
        FROM products
        WHERE store_id = ${storeRow.id} AND is_active = TRUE
        ORDER BY sort_order ASC, created_at DESC
      `,
      sql`
        SELECT
          id,
          section_id,
          name,
          pricing_mode,
          base_price_cop,
          discount_cop,
          discount_pct,
          pick_count,
          fixed_items_text,
          package_stock_limit,
          image_url,
          sort_order
        FROM combos
        WHERE store_id = ${storeRow.id} AND is_active = TRUE
        ORDER BY sort_order ASC, created_at DESC
      `,
      sql`
        SELECT
          cep.combo_id,
          cep.product_id,
          cep.surcharge_cop,
          p.name AS product_name,
          p.stock_qty,
          p.price_cop
        FROM combo_eligible_products cep
        INNER JOIN combos c ON c.id = cep.combo_id
        INNER JOIN products p ON p.id = cep.product_id
        WHERE c.store_id = ${storeRow.id}
          AND c.is_active = TRUE
          AND p.is_active = TRUE
        ORDER BY p.sort_order ASC, p.name ASC
      `,
    ]);

    const eligibleByCombo = new Map();
    for (const row of eligibleRows) {
      if (!eligibleByCombo.has(row.combo_id)) {
        eligibleByCombo.set(row.combo_id, []);
      }
      eligibleByCombo.get(row.combo_id).push({
        product_id: row.product_id,
        surcharge_cop: row.surcharge_cop,
        product_name: row.product_name,
        stock_qty: row.stock_qty,
        price_cop: row.price_cop,
      });
    }

    const hydratedCombos = combos.map((combo) => ({
      ...combo,
      eligible_products: eligibleByCombo.get(combo.id) || [],
    }));

    return sendJson(res, 200, {
      store: {
        name: storeRow.name,
        slug: storeRow.slug,
        whatsapp_number: storeRow.whatsapp_number,
        banner_text: storeRow.banner_text || '',
        payment_methods: Array.isArray(storeRow.payment_methods)
          ? storeRow.payment_methods
          : ['Nequi', 'Daviplata', 'Efectivo'],
        brand_theme: storeRow.brand_theme || {},
      },
      sections,
      products,
      combos: hydratedCombos,
      turnstile_site_key: resolvePublicTurnstileSiteKey(),
    });
  } catch (err) {
    console.error('[public/store] Error:', err);
    return sendJson(res, 500, { error: 'No se pudo cargar la tienda en este momento.' });
  }
}
