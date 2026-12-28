import { loadLocalEnv } from '../../_lib/env.js';
import { getDb } from '../../_lib/db.js';
import { getSession, readJsonBody, sendJson, verifyCsrfOrigin } from '../../_lib/auth.js';
import { getQueryParam, isUuid } from '../../_lib/storeAccess.js';
import { deleteStoreCompletely } from '../../_lib/deleteStore.js';

const PLAN_DEFAULTS = {
  free: { max_products: 30, daily_ai_limit: 3 },
  pro: { max_products: 200, daily_ai_limit: 50 },
};

async function requireSuperAdmin(req, res) {
  loadLocalEnv();
  if (req.method !== 'GET' && !verifyCsrfOrigin(req, res)) {
    return null;
  }

  const session = await getSession(req);
  if (!session) {
    sendJson(res, 401, { error: 'Debes iniciar sesión.' });
    return null;
  }

  // Fuente de verdad: siempre verificar role = 'super_admin' en Neon, sin confiar solo en el JWT
  const sql = getDb();
  const rows = await sql`
    SELECT id, email, role
    FROM users
    WHERE id = ${session.userId} AND role = 'super_admin'
    LIMIT 1
  `;

  if (!rows.length) {
    sendJson(res, 403, { error: 'Acceso restringido solo a Super-Admin.' });
    return null;
  }

  return { admin: rows[0], sql };
}

export default async function handler(req, res) {
  try {
    const ctx = await requireSuperAdmin(req, res);
    if (!ctx) return;

    // GET /api/superadmin — Métricas globales y tabla de tiendas
    if (req.method === 'GET') {
      const [metricsRows, aiTodayRows, stores] = await Promise.all([
        ctx.sql`
          SELECT
            (SELECT COUNT(*)::int FROM stores) AS total_stores,
            (SELECT COUNT(*)::int FROM stores WHERE is_active = TRUE) AS active_stores,
            (SELECT COUNT(*)::int FROM orders WHERE status = 'confirmed') AS total_confirmed_orders,
            (SELECT COALESCE(SUM(total_cop), 0)::bigint FROM orders WHERE status = 'confirmed') AS total_confirmed_gmv_cop
        `,
        ctx.sql`
          SELECT COUNT(*)::int AS ai_calls_today
          FROM ai_usage_logs
          WHERE created_at >= CURRENT_DATE
        `,
        ctx.sql`
          SELECT
            s.id,
            s.name,
            s.slug,
            u.email AS owner_email,
            s.plan,
            s.max_products,
            s.daily_ai_limit,
            s.is_active,
            s.created_at,
            (SELECT COUNT(*)::int FROM products p WHERE p.store_id = s.id) AS products_count,
            (SELECT COUNT(*)::int FROM orders o WHERE o.store_id = s.id AND o.status = 'confirmed') AS confirmed_orders_count,
            (SELECT COALESCE(SUM(o.total_cop), 0)::bigint FROM orders o WHERE o.store_id = s.id AND o.status = 'confirmed') AS confirmed_gmv_cop
          FROM stores s
          INNER JOIN users u ON u.id = s.owner_id
          ORDER BY s.created_at DESC
        `,
      ]);

      const m = metricsRows[0] || {};
      return sendJson(res, 200, {
        admin: { email: ctx.admin.email },
        metrics: {
          total_stores: Number(m.total_stores || 0),
          active_stores: Number(m.active_stores || 0),
          total_confirmed_orders: Number(m.total_confirmed_orders || 0),
          total_confirmed_gmv_cop: Number(m.total_confirmed_gmv_cop || 0),
          ai_calls_today: Number(aiTodayRows[0]?.ai_calls_today || 0),
        },
        stores: stores.map((s) => ({
          ...s,
          confirmed_gmv_cop: Number(s.confirmed_gmv_cop || 0),
        })),
      });
    }

    // PATCH / PUT /api/superadmin — Suspender/Reactivar tienda o cambiar plan (free/pro)
    if (req.method === 'PATCH' || req.method === 'PUT') {
      const body = await readJsonBody(req);
      const storeId = String(body.store_id || body.id || '').trim();
      if (!isUuid(storeId)) {
        return sendJson(res, 400, { error: 'Identificador de tienda inválido.' });
      }

      const existing = await ctx.sql`
        SELECT id, plan, max_products, daily_ai_limit, is_active
        FROM stores
        WHERE id = ${storeId}
        LIMIT 1
      `;
      if (!existing.length) {
        return sendJson(res, 404, { error: 'Tienda no encontrada.' });
      }

      const current = existing[0];
      let nextActive = current.is_active;
      let nextPlan = current.plan;
      let nextMaxProducts = current.max_products;
      let nextDailyAiLimit = current.daily_ai_limit;

      if (typeof body.is_active === 'boolean') {
        nextActive = body.is_active;
      }

      if (body.plan !== undefined) {
        const planKey = String(body.plan).trim().toLowerCase();
        if (!PLAN_DEFAULTS[planKey]) {
          return sendJson(res, 400, { error: 'El plan debe ser "free" o "pro".' });
        }
        nextPlan = planKey;
        nextMaxProducts = PLAN_DEFAULTS[planKey].max_products;
        nextDailyAiLimit = PLAN_DEFAULTS[planKey].daily_ai_limit;
      }

      const updated = await ctx.sql`
        UPDATE stores
        SET
          is_active = ${nextActive},
          plan = ${nextPlan},
          max_products = ${nextMaxProducts},
          daily_ai_limit = ${nextDailyAiLimit},
          ai_credits = CASE
            WHEN plan <> ${nextPlan} THEN ${nextDailyAiLimit}
            ELSE LEAST(ai_credits, ${nextDailyAiLimit})
          END
        WHERE id = ${storeId}
        RETURNING id, name, slug, plan, max_products, daily_ai_limit, is_active
      `;

      return sendJson(res, 200, { ok: true, store: updated[0] });
    }

    // DELETE /api/superadmin — Eliminar permanentemente cualquier tienda (Neon + Vercel Blob)
    if (req.method === 'DELETE') {
      let storeId = getQueryParam(req, 'store_id') || getQueryParam(req, 'id');
      if (!storeId) {
        try {
          const body = await readJsonBody(req);
          storeId = body.store_id || body.id || body.storeId;
        } catch {
          // Sin cuerpo JSON
        }
      }

      storeId = String(storeId || '').trim();
      if (!isUuid(storeId)) {
        return sendJson(res, 400, { error: 'Identificador de tienda inválido.' });
      }

      const result = await deleteStoreCompletely(storeId);
      if (!result.found) {
        return sendJson(res, 404, { error: 'Tienda no encontrada.' });
      }

      return sendJson(res, 200, {
        ok: true,
        deleted: result.store,
        deleted_blobs: result.deletedBlobsCount,
      });
    }

    res.setHeader('Allow', 'GET, PATCH, PUT, DELETE');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  } catch (err) {
    console.error('[superadmin] Error:', err);
    return sendJson(res, 500, { error: 'Error en el panel Super-Admin.' });
  }
}
