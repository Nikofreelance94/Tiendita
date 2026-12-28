import { getDb } from '../_lib/db.js';
import { getSession, readJsonBody, sendJson, verifyCsrfOrigin } from '../_lib/auth.js';
import { validateSlug } from '../_lib/reservedSlugs.js';
import { deleteBlobIfManaged, getQueryParam, isUuid } from '../_lib/storeAccess.js';
import { deleteStoreCompletely } from '../_lib/deleteStore.js';
import { validateGoogleSheetsWebhookUrl } from '../_lib/webhookSecurity.js';

const VALID_ARCHETYPES = new Set(['artesanal', 'minimal', 'vibrante', 'pastel']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const DEFAULT_THEME = {
  archetype: 'artesanal',
  primary: '#4A2C5A',
  secondary: '#F8F3EC',
  accent: '#D96B43',
  logo_url: '',
};

function sanitizeWhatsAppColombia(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('57')) {
    digits = digits.slice(2);
  }
  if (!/^3\d{9}$/.test(digits)) {
    return {
      valid: false,
      value: digits,
      error: 'Ingresa un número de WhatsApp válido de Colombia (10 dígitos, ej. 3001234567).',
    };
  }
  return { valid: true, value: digits, error: null };
}

function sanitizePaymentMethods(raw) {
  if (!Array.isArray(raw)) {
    return ['Nequi', 'Daviplata', 'Efectivo'];
  }
  const cleaned = [];
  const seen = new Set();
  for (const item of raw) {
    const text = String(item || '').trim().slice(0, 50);
    if (text && !seen.has(text.toLowerCase())) {
      seen.add(text.toLowerCase());
      cleaned.push(text);
    }
    if (cleaned.length >= 10) break;
  }
  return cleaned;
}

/**
 * Normaliza brand_theme al formato plano de Neon:
 * { archetype, primary, secondary, accent, logo_url }
 * (Acepta también colores anidados bajo `colors` por compatibilidad).
 */
function sanitizeBrandTheme(raw, fallback = DEFAULT_THEME) {
  const base = fallback && typeof fallback === 'object' ? fallback : DEFAULT_THEME;
  const input = raw && typeof raw === 'object' ? raw : {};
  const colorsIn = input.colors && typeof input.colors === 'object' ? input.colors : {};
  const baseColors = base.colors && typeof base.colors === 'object' ? base.colors : {};

  const archetype = VALID_ARCHETYPES.has(input.archetype)
    ? input.archetype
    : VALID_ARCHETYPES.has(base.archetype)
      ? base.archetype
      : DEFAULT_THEME.archetype;

  const pickColor = (val, fb) =>
    typeof val === 'string' && HEX_COLOR_RE.test(val.trim())
      ? val.trim().toUpperCase()
      : fb;

  const primary = pickColor(
    input.primary ?? colorsIn.primary,
    base.primary || baseColors.primary || DEFAULT_THEME.primary
  );
  const secondary = pickColor(
    input.secondary ?? colorsIn.secondary,
    base.secondary || baseColors.secondary || DEFAULT_THEME.secondary
  );
  const accent = pickColor(
    input.accent ?? colorsIn.accent,
    base.accent || baseColors.accent || DEFAULT_THEME.accent
  );

  const rawLogo =
    input.logo_url !== undefined
      ? input.logo_url
      : input.logoUrl !== undefined
        ? input.logoUrl
        : undefined;

  let logoUrl = base.logo_url || base.logoUrl || '';
  if (rawLogo === null || rawLogo === '') {
    logoUrl = '';
  } else if (typeof rawLogo === 'string' && /^https?:\/\//.test(rawLogo.trim())) {
    logoUrl = rawLogo.trim();
  }

  return {
    archetype,
    primary,
    secondary,
    accent,
    logo_url: logoUrl,
  };
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'GET' && !verifyCsrfOrigin(req, res)) {
      return;
    }

    const session = await getSession(req);
    if (!session) {
      return sendJson(res, 401, { error: 'Debes iniciar sesión para administrar tus tiendas.' });
    }

    const sql = getDb();

    // GET /api/stores — Listar tiendas del usuario autenticado
    if (req.method === 'GET') {
      const stores = await sql`
        SELECT
          id,
          owner_id,
          name,
          slug,
          whatsapp_number,
          banner_text,
          payment_methods,
          brand_theme,
          canva_bg_url,
          webhook_url,
          plan,
          max_products,
          daily_ai_limit,
          order_seq,
          is_active,
          created_at
        FROM stores
        WHERE owner_id = ${session.userId}
        ORDER BY created_at ASC
      `;
      return sendJson(res, 200, { stores });
    }

    // POST /api/stores — Crear nueva tienda
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();

      if (name.length < 2 || name.length > 80) {
        return sendJson(res, 400, {
          error: 'El nombre de la tienda debe tener entre 2 y 80 caracteres.',
        });
      }

      const slugCheck = validateSlug(body.slug || name);
      if (!slugCheck.valid) {
        return sendJson(res, 400, { error: slugCheck.error });
      }

      const waCheck = sanitizeWhatsAppColombia(body.whatsapp_number);
      if (!waCheck.valid) {
        return sendJson(res, 400, { error: waCheck.error });
      }

      const bannerText = String(body.banner_text || '').trim().slice(0, 160);
      const paymentMethods = sanitizePaymentMethods(body.payment_methods);
      if (paymentMethods.length === 0) {
        return sendJson(res, 400, {
          error: 'Agrega al menos un medio de pago para tus clientes.',
        });
      }

      const existing = await sql`
        SELECT id FROM stores WHERE slug = ${slugCheck.slug} LIMIT 1
      `;
      if (existing.length > 0) {
        return sendJson(res, 409, {
          error: `El enlace "/${slugCheck.slug}" ya está ocupado. Prueba con otro nombre.`,
        });
      }

      const brandTheme = sanitizeBrandTheme(body.brand_theme, DEFAULT_THEME);

      try {
        const inserted = await sql`
          INSERT INTO stores (
            owner_id,
            name,
            slug,
            whatsapp_number,
            banner_text,
            payment_methods,
            brand_theme,
            daily_ai_limit
          )
          VALUES (
            ${session.userId},
            ${name},
            ${slugCheck.slug},
            ${waCheck.value},
            ${bannerText},
            ${JSON.stringify(paymentMethods)}::jsonb,
            ${JSON.stringify(brandTheme)}::jsonb,
            3
          )
          RETURNING
            id,
            owner_id,
            name,
            slug,
            whatsapp_number,
            banner_text,
            payment_methods,
            brand_theme,
            canva_bg_url,
            webhook_url,
            plan,
            max_products,
            daily_ai_limit,
            order_seq,
            is_active,
            created_at
        `;
        return sendJson(res, 201, { store: inserted[0] });
      } catch (pgErr) {
        if (pgErr?.code === '23505') {
          return sendJson(res, 409, {
            error: `El enlace "/${slugCheck.slug}" ya está ocupado.`,
          });
        }
        throw pgErr;
      }
    }

    // PUT /api/stores — Actualizar configuración y/o brand_theme de una tienda propia
    if (req.method === 'PUT') {
      const body = await readJsonBody(req);
      const storeId = String(body.id || '').trim();

      if (!isUuid(storeId)) {
        return sendJson(res, 400, { error: 'Identificador de tienda (id) inválido.' });
      }

      const found = await sql`
        SELECT *
        FROM stores
        WHERE id = ${storeId} AND owner_id = ${session.userId}
        LIMIT 1
      `;

      if (!found.length) {
        return sendJson(res, 404, { error: 'Tienda no encontrada o sin permisos.' });
      }

      const current = found[0];
      let nextName = current.name;
      let nextSlug = current.slug;
      let nextWhatsApp = current.whatsapp_number;
      let nextBanner = current.banner_text;
      let nextPayments = current.payment_methods;
      let nextTheme = sanitizeBrandTheme(current.brand_theme, DEFAULT_THEME);
      let nextCanvaBgUrl = current.canva_bg_url || '';
      let nextWebhookUrl = current.webhook_url || '';
      let nextIsActive = current.is_active;

      if (body.name !== undefined) {
        const trimmed = String(body.name || '').trim();
        if (trimmed.length < 2 || trimmed.length > 80) {
          return sendJson(res, 400, {
            error: 'El nombre de la tienda debe tener entre 2 y 80 caracteres.',
          });
        }
        nextName = trimmed;
      }

      if (body.slug !== undefined) {
        const slugCheck = validateSlug(body.slug);
        if (!slugCheck.valid) {
          return sendJson(res, 400, { error: slugCheck.error });
        }
        if (slugCheck.slug !== current.slug) {
          const conflict = await sql`
            SELECT id FROM stores WHERE slug = ${slugCheck.slug} AND id <> ${storeId} LIMIT 1
          `;
          if (conflict.length > 0) {
            return sendJson(res, 409, {
              error: `El enlace "/${slugCheck.slug}" ya está ocupado por otra tienda.`,
            });
          }
          nextSlug = slugCheck.slug;
        }
      }

      if (body.whatsapp_number !== undefined) {
        const waCheck = sanitizeWhatsAppColombia(body.whatsapp_number);
        if (!waCheck.valid) {
          return sendJson(res, 400, { error: waCheck.error });
        }
        nextWhatsApp = waCheck.value;
      }

      if (body.banner_text !== undefined) {
        nextBanner = String(body.banner_text || '').trim().slice(0, 160);
      }

      if (body.payment_methods !== undefined) {
        const cleaned = sanitizePaymentMethods(body.payment_methods);
        if (cleaned.length === 0) {
          return sendJson(res, 400, {
            error: 'Debes mantener al menos un medio de pago.',
          });
        }
        nextPayments = cleaned;
      }

      if (body.brand_theme !== undefined) {
        nextTheme = sanitizeBrandTheme(body.brand_theme, nextTheme);
      }

      if (body.logo_url !== undefined) {
        const nextLogo =
          typeof body.logo_url === 'string' && /^https?:\/\//.test(body.logo_url.trim())
            ? body.logo_url.trim()
            : '';
        nextTheme = { ...nextTheme, logo_url: nextLogo };
      }

      if (body.canva_bg_url !== undefined) {
        nextCanvaBgUrl =
          typeof body.canva_bg_url === 'string' && /^https?:\/\//.test(body.canva_bg_url.trim())
            ? body.canva_bg_url.trim()
            : '';
      }

      if (body.webhook_url !== undefined) {
        const hookCheck = validateGoogleSheetsWebhookUrl(body.webhook_url);
        if (!hookCheck.valid) {
          return sendJson(res, 400, { error: hookCheck.error });
        }
        nextWebhookUrl = hookCheck.url;
      }

      if (typeof body.is_active === 'boolean') {
        nextIsActive = body.is_active;
      }

      const updated = await sql`
        UPDATE stores
        SET
          name = ${nextName},
          slug = ${nextSlug},
          whatsapp_number = ${nextWhatsApp},
          banner_text = ${nextBanner},
          payment_methods = ${JSON.stringify(nextPayments)}::jsonb,
          brand_theme = ${JSON.stringify(nextTheme)}::jsonb,
          canva_bg_url = ${nextCanvaBgUrl},
          webhook_url = ${nextWebhookUrl},
          is_active = ${nextIsActive}
        WHERE id = ${storeId} AND owner_id = ${session.userId}
        RETURNING
          id,
          owner_id,
          name,
          slug,
          whatsapp_number,
          banner_text,
          payment_methods,
          brand_theme,
          canva_bg_url,
          webhook_url,
          plan,
          max_products,
          daily_ai_limit,
          order_seq,
          is_active,
          created_at
      `;

      if (current.canva_bg_url && current.canva_bg_url !== nextCanvaBgUrl) {
        await deleteBlobIfManaged(current.canva_bg_url, {
          storeId: current.id,
          userId: session.userId,
        });
      }

      const prevLogoUrl = current.brand_theme?.logo_url || '';
      if (prevLogoUrl && prevLogoUrl !== nextTheme.logo_url) {
        await deleteBlobIfManaged(prevLogoUrl, {
          storeId: current.id,
          userId: session.userId,
        });
      }

      return sendJson(res, 200, { store: updated[0] });
    }

    // DELETE /api/stores — Eliminar permanentemente una tienda propia (Neon + Vercel Blob)
    if (req.method === 'DELETE') {
      let storeId = getQueryParam(req, 'id') || getQueryParam(req, 'store_id');
      if (!storeId) {
        try {
          const body = await readJsonBody(req);
          storeId = body.id || body.store_id || body.storeId;
        } catch {
          // Sin cuerpo JSON
        }
      }

      storeId = String(storeId || '').trim();
      if (!isUuid(storeId)) {
        return sendJson(res, 400, { error: 'Falta un identificador de tienda válido.' });
      }

      const owned = await sql`
        SELECT id
        FROM stores
        WHERE id = ${storeId} AND owner_id = ${session.userId}
        LIMIT 1
      `;
      if (!owned.length) {
        return sendJson(res, 404, { error: 'Tienda no encontrada o sin permisos para eliminarla.' });
      }

      const result = await deleteStoreCompletely(storeId);
      return sendJson(res, 200, {
        ok: true,
        deleted: result.store,
        deleted_blobs: result.deletedBlobsCount,
      });
    }

    res.setHeader('Allow', 'GET, POST, PUT, DELETE');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  } catch (err) {
    console.error('[stores] Error:', err);
    return sendJson(res, 500, { error: 'Error al procesar la operación de la tienda.' });
  }
}
