import { loadLocalEnv } from './env.js';
import { getDb } from './db.js';
import { checkWindowRateLimit, getClientIp } from './rateLimit.js';

const IP_WINDOW_SECONDS = 60;
const IP_MAX_REQUESTS = 5;
const VALID_ACTIONS = new Set(['brand', 'copy']);

/**
 * Consulta el saldo diario actual de créditos IA de la tienda sin consumir un uso.
 */
export async function getAiQuotaStatus(storeId) {
  loadLocalEnv();
  const sql = getDb();

  const rows = await sql`
    SELECT
      daily_ai_limit,
      CASE
        WHEN ai_credits_reset_date < (NOW() AT TIME ZONE 'America/Bogota')::date
          THEN COALESCE(daily_ai_limit, 3)
        ELSE GREATEST(0, COALESCE(ai_credits, 0))
      END::int AS remaining
    FROM stores
    WHERE id = ${storeId}
    LIMIT 1
  `;

  const limit = Math.max(0, Number(rows[0]?.daily_ai_limit ?? 3));
  const remaining = Math.min(limit, Math.max(0, Number(rows[0]?.remaining ?? limit)));
  const used = Math.max(0, limit - remaining);

  return { used, remaining, limit };
}

/**
 * Verifica rate-limit por IP (5/min en Neon) y descuenta atómicamente 1 crédito
 * con un único UPDATE en `stores` verificando pertenencia (`owner_id = userId`)
 * y saldo disponible (`ai_credits > 0`), con renovación diaria en hora de Colombia.
 */
export async function checkAndConsumeAiQuota(storeId, userId, actionType, req = null) {
  loadLocalEnv();

  if (!VALID_ACTIONS.has(actionType)) {
    return {
      ok: false,
      status: 400,
      error: 'Tipo de acción de IA inválido.',
    };
  }

  // 1. Rate limit persistente por IP (máx 5 peticiones por minuto)
  const ip = getClientIp(req);
  const ipRate = await checkWindowRateLimit({
    key: `ai:ip:${ip}`,
    maxAttempts: IP_MAX_REQUESTS,
    windowSeconds: IP_WINDOW_SECONDS,
  });
  if (!ipRate.allowed) {
    return {
      ok: false,
      status: 429,
      error: 'Demasiadas solicitudes de IA en el último minuto (máx. 5/min). Espera unos segundos.',
    };
  }

  // 2. Descuento atómico en una sola sentencia UPDATE (previene race conditions)
  const sql = getDb();
  const updated = await sql`
    UPDATE stores
    SET
      ai_credits = CASE
        WHEN ai_credits_reset_date < (NOW() AT TIME ZONE 'America/Bogota')::date
          THEN GREATEST(COALESCE(daily_ai_limit, 3) - 1, 0)
        ELSE ai_credits - 1
      END,
      ai_credits_reset_date = (NOW() AT TIME ZONE 'America/Bogota')::date
    WHERE id = ${storeId}
      AND owner_id = ${userId}
      AND (
        (ai_credits_reset_date < (NOW() AT TIME ZONE 'America/Bogota')::date AND COALESCE(daily_ai_limit, 3) > 0)
        OR (ai_credits_reset_date = (NOW() AT TIME ZONE 'America/Bogota')::date AND ai_credits > 0)
      )
    RETURNING ai_credits, daily_ai_limit
  `;

  if (!updated.length) {
    const current = await getAiQuotaStatus(storeId);
    return {
      ok: false,
      status: 429,
      error: `Has alcanzado tus ${current.limit} usos diarios de IA. Se renuevan mañana.`,
      quota: current,
    };
  }

  const limit = Math.max(0, Number(updated[0].daily_ai_limit ?? 3));
  const remaining = Math.max(0, Number(updated[0].ai_credits ?? 0));
  const used = Math.max(0, limit - remaining);

  // Registro auxiliar en ai_usage_logs para analítica global en Super-Admin
  let logId = null;
  try {
    const inserted = await sql`
      INSERT INTO ai_usage_logs (store_id, action_type)
      VALUES (${storeId}, ${actionType})
      RETURNING id
    `;
    logId = inserted[0]?.id || null;
  } catch (logErr) {
    console.warn('[aiQuota] No se pudo insertar ai_usage_logs:', logErr?.message);
  }

  return {
    ok: true,
    logId,
    used,
    remaining,
    limit,
  };
}

/**
 * Reembolsa atómicamente el crédito en `stores` y limpia el log si Gemini falla.
 */
export async function refundAiQuota({ storeId, userId, logId }) {
  try {
    const sql = getDb();
    if (storeId && userId) {
      await sql`
        UPDATE stores
        SET ai_credits = LEAST(COALESCE(daily_ai_limit, 3), ai_credits + 1)
        WHERE id = ${storeId} AND owner_id = ${userId}
      `;
    }
    if (logId) {
      await sql`DELETE FROM ai_usage_logs WHERE id = ${logId}`;
    }
  } catch (err) {
    console.warn('[aiQuota] Error reembolsando crédito IA:', err?.message);
  }
}
