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
  if (!Number.isFinite(n) || n < 0) return NaN;
  return Math.round(n);
}

function sanitizeImageUrl(raw) {
  if (raw === null || raw === undefined || raw === '') return '';
  const str = String(raw).trim();
  return /^https?:\/\//.test(str) ? str : '';
}

function computeComboMaxStock(combo, eligibleRows) {
  const pickCount = Math.max(1, Number(combo.pick_count) || 1);
  const totalFlavorUnits = eligibleRows.reduce((acc, item) => {
    if (item.is_active === false) return acc;
    return acc + Math.max(0, Number(item.stock_qty) || 0);
  }, 0);
  const byFlavors = Math.floor(totalFlavorUnits / pickCount);

  if (combo.package_stock_limit !== null && combo.package_stock_limit !== undefined) {
    return Math.max(0, Math.min(Number(combo.package_stock_limit), byFlavors));
  }
  return Math.max(0, byFlavors);
}

function sanitizePricingMode(raw) {
  return String(raw || '').trim().toLowerCase() === 'dynamic' ? 'dynamic' : 'fixed';
}

function parseDiscountPct(raw) {
  if (raw === undefined || raw === null || raw === '') return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > 100) return NaN;
  return n;
}

async function hydrateCombos(sql, storeId, comboIdFilter = null) {
  const combos = comboIdFilter
    ? await sql`
        SELECT
          id,
          store_id,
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
          is_active,
          sort_order,
          created_at
        FROM combos
        WHERE store_id = ${storeId} AND id = ${comboIdFilter}
        LIMIT 1
      `
    : await sql`
        SELECT
          id,
          store_id,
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
          is_active,
          sort_order,
          created_at
        FROM combos
        WHERE store_id = ${storeId}
        ORDER BY sort_order ASC, created_at DESC
      `;

  if (!combos.length) return [];

  const eligibleRows = comboIdFilter
    ? await sql`
        SELECT
          cep.id,
          cep.combo_id,
          cep.product_id,
          cep.surcharge_cop,
          p.name AS product_name,
          p.stock_qty,
          p.price_cop,
          p.is_active
        FROM combo_eligible_products cep
        INNER JOIN products p ON p.id = cep.product_id
        WHERE cep.combo_id = ${comboIdFilter}
        ORDER BY p.sort_order ASC, p.name ASC
      `
    : await sql`
        SELECT
          cep.id,
          cep.combo_id,
          cep.product_id,
          cep.surcharge_cop,
          p.name AS product_name,
          p.stock_qty,
          p.price_cop,
          p.is_active
        FROM combo_eligible_products cep
        INNER JOIN combos c ON c.id = cep.combo_id
        INNER JOIN products p ON p.id = cep.product_id
        WHERE c.store_id = ${storeId}
        ORDER BY p.sort_order ASC, p.name ASC
      `;

  const byCombo = new Map();
  for (const row of eligibleRows) {
    if (!byCombo.has(row.combo_id)) {
      byCombo.set(row.combo_id, []);
    }
    byCombo.get(row.combo_id).push({
      product_id: row.product_id,
      surcharge_cop: row.surcharge_cop,
      product_name: row.product_name,
      stock_qty: row.stock_qty,
      price_cop: row.price_cop,
      is_active: row.is_active,
    });
  }

  return combos.map((combo) => {
    const eligible = byCombo.get(combo.id) || [];
    return {
      ...combo,
      eligible_products: eligible,
      max_available_stock: computeComboMaxStock(combo, eligible),
    };
  });
}

async function sanitizeEligibleProducts(sql, storeId, rawList) {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return {
      valid: false,
      error: 'Selecciona al menos un producto elegible para armar el combo.',
    };
  }

  const deduped = new Map();
  for (const entry of rawList) {
    const pid = String(entry?.product_id || '').trim();
    if (!isUuid(pid)) {
      return { valid: false, error: 'Uno de los productos elegibles tiene un ID inválido.' };
    }
    const surcharge = parseNonNegInt(entry?.surcharge_cop, 0);
    if (Number.isNaN(surcharge)) {
      return {
        valid: false,
        error: 'El recargo en COP debe ser un número entero mayor o igual a 0.',
      };
    }
    deduped.set(pid, surcharge);
  }

  const candidateIds = Array.from(deduped.keys());
  const ownedProducts = await sql`
    SELECT id
    FROM products
    WHERE store_id = ${storeId} AND id = ANY(${candidateIds}::uuid[])
  `;

  if (ownedProducts.length !== candidateIds.length) {
    return {
      valid: false,
      error: 'Todos los productos elegibles deben pertenecer a esta tienda.',
    };
  }

  return {
    valid: true,
    items: candidateIds.map((product_id) => ({
      product_id,
      surcharge_cop: deduped.get(product_id),
    })),
  };
}

export default async function handler(req, res) {
  try {
    // GET /api/catalog/combos?store_id=...
    if (req.method === 'GET') {
      const storeId = getQueryParam(req, 'store_id');
      const ctx = await requireOwnedStore(req, res, storeId);
      if (!ctx) return;

      const combos = await hydrateCombos(ctx.sql, ctx.store.id);
      return sendJson(res, 200, { combos });
    }

    // POST /api/catalog/combos — Crear combo armable + productos elegibles
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const ctx = await requireOwnedStore(req, res, body.store_id);
      if (!ctx) return;

      const name = String(body.name || '').trim();
      if (name.length < 2 || name.length > 90) {
        return sendJson(res, 400, {
          error: 'El nombre del combo debe tener entre 2 y 90 caracteres.',
        });
      }

      const pricingMode = sanitizePricingMode(body.pricing_mode);

      const basePrice = parseNonNegInt(body.base_price_cop, 0);
      if (basePrice === null || Number.isNaN(basePrice)) {
        return sendJson(res, 400, {
          error: 'Ingresa un precio base / costo de empaque válido en pesos colombianos.',
        });
      }

      const discountPct =
        pricingMode === 'dynamic' ? parseDiscountPct(body.discount_pct) : 0;
      if (Number.isNaN(discountPct)) {
        return sendJson(res, 400, {
          error: 'El descuento del kit (%) debe ser un número entero entre 0 y 100.',
        });
      }
      const discountCop = 0;

      const pickCount = parseNonNegInt(body.pick_count);
      if (pickCount === null || Number.isNaN(pickCount) || pickCount < 1) {
        return sendJson(res, 400, {
          error: 'La cantidad a elegir (pick_count) debe ser al menos 1.',
        });
      }

      let packageStockLimit = null;
      if (
        body.package_stock_limit !== undefined &&
        body.package_stock_limit !== null &&
        body.package_stock_limit !== ''
      ) {
        const parsedLimit = parseNonNegInt(body.package_stock_limit);
        if (Number.isNaN(parsedLimit)) {
          return sendJson(res, 400, {
            error: 'El tope de empaques debe ser un número entero mayor o igual a 0.',
          });
        }
        packageStockLimit = parsedLimit;
      }

      const sectionCheck = await resolveOwnedSectionId(ctx.sql, ctx.store.id, body.section_id);
      if (!sectionCheck.valid) {
        return sendJson(res, 400, { error: sectionCheck.error });
      }

      const eligibleCheck = await sanitizeEligibleProducts(
        ctx.sql,
        ctx.store.id,
        body.eligible_products
      );
      if (!eligibleCheck.valid) {
        return sendJson(res, 400, { error: eligibleCheck.error });
      }

      const fixedItemsText = String(body.fixed_items_text || '').trim().slice(0, 240);
      const imageUrl = sanitizeImageUrl(body.image_url);
      const isActive = typeof body.is_active === 'boolean' ? body.is_active : true;

      const maxRows = await ctx.sql`
        SELECT COALESCE(MAX(sort_order), -1)::int AS max_order
        FROM combos
        WHERE store_id = ${ctx.store.id}
      `;
      const sortOrder = Number.isInteger(body.sort_order)
        ? body.sort_order
        : (maxRows[0]?.max_order ?? -1) + 1;

      const inserted = await ctx.sql`
        INSERT INTO combos (
          store_id,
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
          is_active,
          sort_order
        )
        VALUES (
          ${ctx.store.id},
          ${sectionCheck.value},
          ${name},
          ${pricingMode},
          ${basePrice},
          ${discountCop},
          ${discountPct},
          ${pickCount},
          ${fixedItemsText},
          ${packageStockLimit},
          ${imageUrl},
          ${isActive},
          ${sortOrder}
        )
        RETURNING id
      `;

      const comboId = inserted[0].id;
      for (const item of eligibleCheck.items) {
        await ctx.sql`
          INSERT INTO combo_eligible_products (combo_id, product_id, surcharge_cop)
          VALUES (${comboId}, ${item.product_id}, 0)
        `;
      }

      const [hydrated] = await hydrateCombos(ctx.sql, ctx.store.id, comboId);
      return sendJson(res, 201, { combo: hydrated });
    }

    // PUT /api/catalog/combos — Actualizar combo y reemplazar combo_eligible_products limpiamente
    if (req.method === 'PUT') {
      const body = await readJsonBody(req);
      const ctx = await requireOwnedStore(req, res, body.store_id);
      if (!ctx) return;

      const comboId = String(body.id || '').trim();
      if (!isUuid(comboId)) {
        return sendJson(res, 400, { error: 'Falta un id de combo válido.' });
      }

      const existingRows = await ctx.sql`
        SELECT *
        FROM combos
        WHERE id = ${comboId} AND store_id = ${ctx.store.id}
        LIMIT 1
      `;
      if (!existingRows.length) {
        return sendJson(res, 404, { error: 'Combo no encontrado.' });
      }

      const current = existingRows[0];
      let nextName = current.name;
      let nextSectionId = current.section_id;
      let nextPricingMode = sanitizePricingMode(current.pricing_mode);
      let nextBasePrice = current.base_price_cop;
      const nextDiscountCop = 0;
      let nextDiscountPct = Math.min(100, Math.max(0, Number(current.discount_pct) || 0));
      let nextPickCount = current.pick_count;
      let nextFixedText = current.fixed_items_text || '';
      let nextPackageLimit = current.package_stock_limit;
      let nextImageUrl = current.image_url || '';
      let nextIsActive = current.is_active;
      let nextSort = current.sort_order;

      if (body.name !== undefined) {
        const trimmed = String(body.name || '').trim();
        if (trimmed.length < 2 || trimmed.length > 90) {
          return sendJson(res, 400, {
            error: 'El nombre del combo debe tener entre 2 y 90 caracteres.',
          });
        }
        nextName = trimmed;
      }

      if (body.section_id !== undefined) {
        const sectionCheck = await resolveOwnedSectionId(ctx.sql, ctx.store.id, body.section_id);
        if (!sectionCheck.valid) {
          return sendJson(res, 400, { error: sectionCheck.error });
        }
        nextSectionId = sectionCheck.value;
      }

      if (body.pricing_mode !== undefined) {
        nextPricingMode = sanitizePricingMode(body.pricing_mode);
        if (nextPricingMode === 'fixed') {
          nextDiscountPct = 0;
        }
      }

      if (body.base_price_cop !== undefined) {
        const parsed = parseNonNegInt(body.base_price_cop, 0);
        if (parsed === null || Number.isNaN(parsed)) {
          return sendJson(res, 400, { error: 'Precio base / costo de empaque en COP inválido.' });
        }
        nextBasePrice = parsed;
      }

      if (body.discount_pct !== undefined) {
        const parsedPct = parseDiscountPct(body.discount_pct);
        if (Number.isNaN(parsedPct)) {
          return sendJson(res, 400, {
            error: 'El descuento del kit (%) debe ser un número entero entre 0 y 100.',
          });
        }
        nextDiscountPct = nextPricingMode === 'dynamic' ? parsedPct : 0;
      }

      if (body.pick_count !== undefined) {
        const parsed = parseNonNegInt(body.pick_count);
        if (parsed === null || Number.isNaN(parsed) || parsed < 1) {
          return sendJson(res, 400, { error: 'pick_count debe ser al menos 1.' });
        }
        nextPickCount = parsed;
      }

      if (body.fixed_items_text !== undefined) {
        nextFixedText = String(body.fixed_items_text || '').trim().slice(0, 240);
      }

      if (body.package_stock_limit !== undefined) {
        if (body.package_stock_limit === null || body.package_stock_limit === '') {
          nextPackageLimit = null;
        } else {
          const parsedLimit = parseNonNegInt(body.package_stock_limit);
          if (Number.isNaN(parsedLimit)) {
            return sendJson(res, 400, {
              error: 'El tope de empaques debe ser un entero mayor o igual a 0.',
            });
          }
          nextPackageLimit = parsedLimit;
        }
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

      let nextEligibleItems = null;
      if (body.eligible_products !== undefined) {
        const eligibleCheck = await sanitizeEligibleProducts(
          ctx.sql,
          ctx.store.id,
          body.eligible_products
        );
        if (!eligibleCheck.valid) {
          return sendJson(res, 400, { error: eligibleCheck.error });
        }
        nextEligibleItems = eligibleCheck.items;
      }

      await ctx.sql`
        UPDATE combos
        SET
          section_id = ${nextSectionId},
          name = ${nextName},
          pricing_mode = ${nextPricingMode},
          base_price_cop = ${nextBasePrice},
          discount_cop = ${nextDiscountCop},
          discount_pct = ${nextDiscountPct},
          pick_count = ${nextPickCount},
          fixed_items_text = ${nextFixedText},
          package_stock_limit = ${nextPackageLimit},
          image_url = ${nextImageUrl},
          is_active = ${nextIsActive},
          sort_order = ${nextSort}
        WHERE id = ${comboId} AND store_id = ${ctx.store.id}
      `;

      // Reemplazo limpio de la tabla pivote combo_eligible_products
      if (nextEligibleItems) {
        await ctx.sql`
          DELETE FROM combo_eligible_products WHERE combo_id = ${comboId}
        `;
        for (const item of nextEligibleItems) {
          await ctx.sql`
            INSERT INTO combo_eligible_products (combo_id, product_id, surcharge_cop)
            VALUES (${comboId}, ${item.product_id}, 0)
          `;
        }
      }

      if (current.image_url && current.image_url !== nextImageUrl) {
        await deleteBlobIfManaged(current.image_url, {
          storeId: ctx.store.id,
          userId: ctx.session.userId,
        });
      }

      const [hydrated] = await hydrateCombos(ctx.sql, ctx.store.id, comboId);
      return sendJson(res, 200, { combo: hydrated });
    }

    // DELETE /api/catalog/combos?store_id=...&id=...
    if (req.method === 'DELETE') {
      let storeId = getQueryParam(req, 'store_id');
      let comboId = getQueryParam(req, 'id');

      if (!storeId || !comboId) {
        try {
          const body = await readJsonBody(req);
          storeId = storeId || body.store_id;
          comboId = comboId || body.id;
        } catch {
          // Sin cuerpo JSON
        }
      }

      const ctx = await requireOwnedStore(req, res, storeId);
      if (!ctx) return;

      if (!isUuid(String(comboId || ''))) {
        return sendJson(res, 400, { error: 'Identificador de combo inválido.' });
      }

      const deleted = await ctx.sql`
        DELETE FROM combos
        WHERE id = ${comboId} AND store_id = ${ctx.store.id}
        RETURNING id, image_url
      `;

      if (!deleted.length) {
        return sendJson(res, 404, { error: 'Combo no encontrado.' });
      }

      const deletedBlob = await deleteBlobIfManaged(deleted[0].image_url, {
        storeId: ctx.store.id,
        userId: ctx.session.userId,
      });
      return sendJson(res, 200, { ok: true, id: deleted[0].id, deletedBlob });
    }

    res.setHeader('Allow', 'GET, POST, PUT, DELETE');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  } catch (err) {
    console.error('[catalog/combos] Error:', err);
    return sendJson(res, 500, { error: 'Error al gestionar los combos armables.' });
  }
}
