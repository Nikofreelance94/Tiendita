import { readJsonBody, sendJson } from '../../_lib/auth.js';
import { getQueryParam, isUuid, requireOwnedStore } from '../../_lib/storeAccess.js';

export default async function handler(req, res) {
  try {
    // GET /api/catalog/sections?store_id=...
    if (req.method === 'GET') {
      const storeId = getQueryParam(req, 'store_id');
      const ctx = await requireOwnedStore(req, res, storeId);
      if (!ctx) return;

      const sections = await ctx.sql`
        SELECT id, store_id, name, sort_order, is_active
        FROM sections
        WHERE store_id = ${ctx.store.id}
        ORDER BY sort_order ASC, name ASC
      `;
      return sendJson(res, 200, { sections });
    }

    // POST /api/catalog/sections — Crear sección
    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      const ctx = await requireOwnedStore(req, res, body.store_id);
      if (!ctx) return;

      const name = String(body.name || '').trim();
      if (name.length < 1 || name.length > 50) {
        return sendJson(res, 400, {
          error: 'El nombre de la sección debe tener entre 1 y 50 caracteres.',
        });
      }

      let sortOrder = Number.isInteger(body.sort_order) ? body.sort_order : null;
      if (sortOrder === null) {
        const maxRows = await ctx.sql`
          SELECT COALESCE(MAX(sort_order), -1)::int AS max_order
          FROM sections
          WHERE store_id = ${ctx.store.id}
        `;
        sortOrder = (maxRows[0]?.max_order ?? -1) + 1;
      }

      const isActive = typeof body.is_active === 'boolean' ? body.is_active : true;

      const inserted = await ctx.sql`
        INSERT INTO sections (store_id, name, sort_order, is_active)
        VALUES (${ctx.store.id}, ${name}, ${sortOrder}, ${isActive})
        RETURNING id, store_id, name, sort_order, is_active
      `;

      return sendJson(res, 201, { section: inserted[0] });
    }

    // PUT /api/catalog/sections — Renombrar, actualizar o reordenar en bloque
    if (req.method === 'PUT') {
      const body = await readJsonBody(req);
      const ctx = await requireOwnedStore(req, res, body.store_id);
      if (!ctx) return;

      // Reordenamiento masivo: { store_id, ordered_ids: [uuid1, uuid2, ...] }
      if (Array.isArray(body.ordered_ids)) {
        const ids = body.ordered_ids.map((v) => String(v).trim()).filter(isUuid);
        for (let idx = 0; idx < ids.length; idx += 1) {
          await ctx.sql`
            UPDATE sections
            SET sort_order = ${idx}
            WHERE id = ${ids[idx]} AND store_id = ${ctx.store.id}
          `;
        }
        const sections = await ctx.sql`
          SELECT id, store_id, name, sort_order, is_active
          FROM sections
          WHERE store_id = ${ctx.store.id}
          ORDER BY sort_order ASC, name ASC
        `;
        return sendJson(res, 200, { sections });
      }

      const sectionId = String(body.id || '').trim();
      if (!isUuid(sectionId)) {
        return sendJson(res, 400, { error: 'Falta un id de sección válido.' });
      }

      const existing = await ctx.sql`
        SELECT id, name, sort_order, is_active
        FROM sections
        WHERE id = ${sectionId} AND store_id = ${ctx.store.id}
        LIMIT 1
      `;
      if (!existing.length) {
        return sendJson(res, 404, { error: 'Sección no encontrada.' });
      }

      const current = existing[0];
      let nextName = current.name;
      let nextSort = current.sort_order;
      let nextActive = current.is_active;

      if (body.name !== undefined) {
        const trimmed = String(body.name || '').trim();
        if (trimmed.length < 1 || trimmed.length > 50) {
          return sendJson(res, 400, {
            error: 'El nombre de la sección debe tener entre 1 y 50 caracteres.',
          });
        }
        nextName = trimmed;
      }

      if (body.sort_order !== undefined) {
        const parsed = Number(body.sort_order);
        if (!Number.isInteger(parsed)) {
          return sendJson(res, 400, { error: 'sort_order debe ser un número entero.' });
        }
        nextSort = parsed;
      }

      if (typeof body.is_active === 'boolean') {
        nextActive = body.is_active;
      }

      const updated = await ctx.sql`
        UPDATE sections
        SET name = ${nextName}, sort_order = ${nextSort}, is_active = ${nextActive}
        WHERE id = ${sectionId} AND store_id = ${ctx.store.id}
        RETURNING id, store_id, name, sort_order, is_active
      `;

      return sendJson(res, 200, { section: updated[0] });
    }

    // DELETE /api/catalog/sections?store_id=...&id=...
    if (req.method === 'DELETE') {
      let storeId = getQueryParam(req, 'store_id');
      let sectionId = getQueryParam(req, 'id');

      if (!storeId || !sectionId) {
        try {
          const body = await readJsonBody(req);
          storeId = storeId || body.store_id;
          sectionId = sectionId || body.id;
        } catch {
          // Sin cuerpo JSON
        }
      }

      const ctx = await requireOwnedStore(req, res, storeId);
      if (!ctx) return;

      if (!isUuid(String(sectionId || ''))) {
        return sendJson(res, 400, { error: 'Identificador de sección inválido.' });
      }

      const deleted = await ctx.sql`
        DELETE FROM sections
        WHERE id = ${sectionId} AND store_id = ${ctx.store.id}
        RETURNING id
      `;

      if (!deleted.length) {
        return sendJson(res, 404, { error: 'Sección no encontrada.' });
      }

      return sendJson(res, 200, { ok: true, id: deleted[0].id });
    }

    res.setHeader('Allow', 'GET, POST, PUT, DELETE');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  } catch (err) {
    console.error('[catalog/sections] Error:', err);
    return sendJson(res, 500, { error: 'Error al gestionar las secciones.' });
  }
}
