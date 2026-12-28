import { readJsonBody, sendJson } from '../../_lib/auth.js';
import {
  deleteBlobIfManaged,
  getQueryParam,
  isUuid,
  requireOwnedStore,
  resolveOwnedSectionId,
} from '../../_lib/storeAccess.js';

function parseNonNegInt(raw, fallback = null) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(Math.round(n))) {
    return NaN;
  }
  return Math.round(n);
}

function sanitizeImageUrl(raw) {
  if (raw === null || raw === undefined || raw === '') return '';
  const str = String(raw).trim();
  if (/^https?:\/\//.test(str)) return str;
  return '';
}

function sanitizeDescription(raw) {
  if (raw === null || raw === undefined) return '';
  return String(raw).trim().slice(0, 180);
}

async function getActiveProductCount(sql, storeId) {
  const rows = await sql`
    SELECT COUNT(*)::int AS total
    FROM products
    WHERE store_id = ${storeId} AND is_active = TRUE
  `;
  return rows[0]?.total ?? 0;
}

export default async function handler(req, res) {
  try {
    // GET /api/catalog/products?store_id=...
    if (req.method === 'GET') {
      const storeId = getQueryParam(req, 'store_id');
      const ctx = await requireOwnedStore(req, res, storeId);
      if (!ctx) return;

      const products = await ctx.sql`
        SELECT
          id,
          store_id,
          section_id,
          name,
          description,
          price_cop,
          stock_qty,
          image_url,
          is_active,
          sort_order,
          created_at
        FROM products
        WHERE store_id = ${ctx.store.id}
        ORDER BY sort_order ASC, created_at DESC
      `;

      const activeCount = products.filter((p) => p.is_active).length;

      return sendJson(res, 200, {
        products,
        active_count: activeCount,
        max_products: ctx.store.max_products,
        plan: ctx.store.plan,
      });
    }

    // POST /api/catalog/products — Crear producto respetando límite del plan
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const ctx = await requireOwnedStore(req, res, body.store_id);
      if (!ctx) return;

      const name = String(body.name || '').trim();
      if (name.length < 2 || name.length > 90) {
        return sendJson(res, 400, {
          error: 'El nombre del producto debe tener entre 2 y 90 caracteres.',
        });
      }

      const priceCop = parseNonNegInt(body.price_cop);
      if (priceCop === null || Number.isNaN(priceCop)) {
        return sendJson(res, 400, {
          error: 'Ingresa un precio válido en pesos colombianos (sin decimales).',
        });
      }

      const stockQty = parseNonNegInt(body.stock_qty, 0);
      if (Number.isNaN(stockQty)) {
        return sendJson(res, 400, {
          error: 'El inventario debe ser un número entero mayor o igual a 0.',
        });
      }

      const sectionCheck = await resolveOwnedSectionId(ctx.sql, ctx.store.id, body.section_id);
      if (!sectionCheck.valid) {
        return sendJson(res, 400, { error: sectionCheck.error });
      }

      const isActive = typeof body.is_active === 'boolean' ? body.is_active : true;
      const imageUrl = sanitizeImageUrl(body.image_url);
      const description = sanitizeDescription(body.description);

      // Regla de plan: verificar cuota contra stores.max_products
      const activeCount = await getActiveProductCount(ctx.sql, ctx.store.id);
      if (isActive && activeCount >= ctx.store.max_products) {
        return sendJson(res, 403, {
          error: `Alcanzaste el límite de ${ctx.store.max_products} productos activos en tu plan ${ctx.store.plan.toUpperCase()}. Desactiva alguno o pasa al plan Pro para publicar más.`,
          code: 'PRODUCT_LIMIT_REACHED',
          active_count: activeCount,
          max_products: ctx.store.max_products,
        });
      }

      let sortOrder = Number.isInteger(body.sort_order) ? body.sort_order : 0;
      if (body.sort_order === undefined) {
        const maxRows = await ctx.sql`
          SELECT COALESCE(MAX(sort_order), -1)::int AS max_order
          FROM products
          WHERE store_id = ${ctx.store.id}
        `;
        sortOrder = (maxRows[0]?.max_order ?? -1) + 1;
      }

      const inserted = await ctx.sql`
        INSERT INTO products (
          store_id,
          section_id,
          name,
          description,
          price_cop,
          stock_qty,
          image_url,
          is_active,
          sort_order
        )
        VALUES (
          ${ctx.store.id},
          ${sectionCheck.value},
          ${name},
          ${description},
          ${priceCop},
          ${stockQty},
          ${imageUrl},
          ${isActive},
          ${sortOrder}
        )
        RETURNING
          id,
          store_id,
          section_id,
          name,
          description,
          price_cop,
          stock_qty,
          image_url,
          is_active,
          sort_order,
          created_at
      `;

      return sendJson(res, 201, {
        product: inserted[0],
        active_count: isActive ? activeCount + 1 : activeCount,
        max_products: ctx.store.max_products,
      });
    }

    // PUT /api/catalog/products — Editar producto
    if (req.method === 'PUT') {
      const body = await readJsonBody(req);
      const ctx = await requireOwnedStore(req, res, body.store_id);
      if (!ctx) return;

      const productId = String(body.id || '').trim();
      if (!isUuid(productId)) {
        return sendJson(res, 400, { error: 'Falta un id de producto válido.' });
      }

      const existingRows = await ctx.sql`
        SELECT *
        FROM products
        WHERE id = ${productId} AND store_id = ${ctx.store.id}
        LIMIT 1
      `;
      if (!existingRows.length) {
        return sendJson(res, 404, { error: 'Producto no encontrado.' });
      }

      const current = existingRows[0];
      let nextName = current.name;
      let nextDescription = current.description || '';
      let nextSectionId = current.section_id;
      let nextPrice = current.price_cop;
      let nextStock = current.stock_qty;
      let nextImageUrl = current.image_url || '';
      let nextIsActive = current.is_active;
      let nextSort = current.sort_order;

      if (body.name !== undefined) {
        const trimmed = String(body.name || '').trim();
        if (trimmed.length < 2 || trimmed.length > 90) {
          return sendJson(res, 400, {
            error: 'El nombre del producto debe tener entre 2 y 90 caracteres.',
          });
        }
        nextName = trimmed;
      }

      if (body.description !== undefined) {
        nextDescription = sanitizeDescription(body.description);
      }

      if (body.section_id !== undefined) {
        const sectionCheck = await resolveOwnedSectionId(ctx.sql, ctx.store.id, body.section_id);
        if (!sectionCheck.valid) {
          return sendJson(res, 400, { error: sectionCheck.error });
        }
        nextSectionId = sectionCheck.value;
      }

      if (body.price_cop !== undefined) {
        const parsed = parseNonNegInt(body.price_cop);
        if (parsed === null || Number.isNaN(parsed)) {
          return sendJson(res, 400, {
            error: 'Ingresa un precio válido en pesos colombianos (sin decimales).',
          });
        }
        nextPrice = parsed;
      }

      if (body.stock_qty !== undefined) {
        const parsed = parseNonNegInt(body.stock_qty);
        if (parsed === null || Number.isNaN(parsed)) {
          return sendJson(res, 400, {
            error: 'El stock debe ser un número entero mayor o igual a 0.',
          });
        }
        nextStock = parsed;
      }

      if (body.image_url !== undefined) {
        nextImageUrl = sanitizeImageUrl(body.image_url);
      }

      if (typeof body.is_active === 'boolean') {
        nextIsActive = body.is_active;
      }

      if (body.sort_order !== undefined && Number.isInteger(Number(body.sort_order))) {
        nextSort = Number(body.sort_order);
      }

      // Verificar límite si está reactivando un producto inactivo
      if (!current.is_active && nextIsActive) {
        const activeCount = await getActiveProductCount(ctx.sql, ctx.store.id);
        if (activeCount >= ctx.store.max_products) {
          return sendJson(res, 403, {
            error: `Ya tienes ${ctx.store.max_products} productos activos en tu plan ${ctx.store.plan.toUpperCase()}. Desactiva otro primero.`,
            code: 'PRODUCT_LIMIT_REACHED',
          });
        }
      }

      const updated = await ctx.sql`
        UPDATE products
        SET
          section_id = ${nextSectionId},
          name = ${nextName},
          description = ${nextDescription},
          price_cop = ${nextPrice},
          stock_qty = ${nextStock},
          image_url = ${nextImageUrl},
          is_active = ${nextIsActive},
          sort_order = ${nextSort}
        WHERE id = ${productId} AND store_id = ${ctx.store.id}
        RETURNING
          id,
          store_id,
          section_id,
          name,
          description,
          price_cop,
          stock_qty,
          image_url,
          is_active,
          sort_order,
          created_at
      `;

      // Si se borró o reemplazó la foto sin usar oldUrl en /api/upload, limpiamos el blob previo de esta tienda
      if (current.image_url && current.image_url !== nextImageUrl) {
        await deleteBlobIfManaged(current.image_url, {
          storeId: ctx.store.id,
          userId: ctx.session.userId,
        });
      }

      const activeCount = await getActiveProductCount(ctx.sql, ctx.store.id);
      return sendJson(res, 200, {
        product: updated[0],
        active_count: activeCount,
        max_products: ctx.store.max_products,
      });
    }

    // PATCH /api/catalog/products — Ajuste rápido de stock en 1 toque (+/- delta o stock_qty exacto)
    if (req.method === 'PATCH') {
      const body = await readJsonBody(req);
      const ctx = await requireOwnedStore(req, res, body.store_id);
      if (!ctx) return;

      const productId = String(body.id || '').trim();
      if (!isUuid(productId)) {
        return sendJson(res, 400, { error: 'Falta un id de producto válido.' });
      }

      let updated;
      if (body.delta !== undefined) {
        const delta = Number(body.delta);
        if (!Number.isInteger(delta) || delta < -10000 || delta > 10000) {
          return sendJson(res, 400, { error: 'El ajuste de stock (delta) debe ser un entero.' });
        }
        updated = await ctx.sql`
          UPDATE products
          SET stock_qty = GREATEST(0, stock_qty + ${delta})
          WHERE id = ${productId} AND store_id = ${ctx.store.id}
          RETURNING
            id,
            store_id,
            section_id,
            name,
            price_cop,
            stock_qty,
            image_url,
            is_active,
            sort_order,
            created_at
        `;
      } else if (body.stock_qty !== undefined) {
        const exactStock = parseNonNegInt(body.stock_qty);
        if (exactStock === null || Number.isNaN(exactStock)) {
          return sendJson(res, 400, {
            error: 'stock_qty debe ser un número entero mayor o igual a 0.',
          });
        }
        updated = await ctx.sql`
          UPDATE products
          SET stock_qty = ${exactStock}
          WHERE id = ${productId} AND store_id = ${ctx.store.id}
          RETURNING
            id,
            store_id,
            section_id,
            name,
            price_cop,
            stock_qty,
            image_url,
            is_active,
            sort_order,
            created_at
        `;
      } else {
        return sendJson(res, 400, {
          error: 'Envía "delta" (+/-) o "stock_qty" exacto para ajustar inventario.',
        });
      }

      if (!updated.length) {
        return sendJson(res, 404, { error: 'Producto no encontrado.' });
      }

      return sendJson(res, 200, { product: updated[0] });
    }

    // DELETE /api/catalog/products?store_id=...&id=... — Borrar producto y su foto en Vercel Blob
    if (req.method === 'DELETE') {
      let storeId = getQueryParam(req, 'store_id');
      let productId = getQueryParam(req, 'id');

      if (!storeId || !productId) {
        try {
          const body = await readJsonBody(req);
          storeId = storeId || body.store_id;
          productId = productId || body.id;
        } catch {
          // Sin cuerpo JSON
        }
      }

      const ctx = await requireOwnedStore(req, res, storeId);
      if (!ctx) return;

      if (!isUuid(String(productId || ''))) {
        return sendJson(res, 400, { error: 'Identificador de producto inválido.' });
      }

      const deleted = await ctx.sql`
        DELETE FROM products
        WHERE id = ${productId} AND store_id = ${ctx.store.id}
        RETURNING id, image_url
      `;

      if (!deleted.length) {
        return sendJson(res, 404, { error: 'Producto no encontrado.' });
      }

      const deletedBlob = await deleteBlobIfManaged(deleted[0].image_url, {
        storeId: ctx.store.id,
        userId: ctx.session.userId,
      });
      const activeCount = await getActiveProductCount(ctx.sql, ctx.store.id);

      return sendJson(res, 200, {
        ok: true,
        id: deleted[0].id,
        deletedBlob,
        active_count: activeCount,
        max_products: ctx.store.max_products,
      });
    }

    res.setHeader('Allow', 'GET, POST, PUT, PATCH, DELETE');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  } catch (err) {
    console.error('[catalog/products] Error:', err);
    return sendJson(res, 500, { error: 'Error al gestionar los productos.' });
  }
}
