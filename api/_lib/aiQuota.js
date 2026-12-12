import { loadLocalEnv } from './env.js';
import { getDb } from './db.js';

// Rate limit en memoria por IP: máx 5 peticiones de IA por minuto
const IP_WINDOW_MS = 60 * 1000;
const IP_MAX_REQUESTS = 5;
const aiIpHits = new Map();

const VALID_ACTIONS = new Set(['brand', 'copy']);

function getClientIp(req) {
  if (!req?.headers) return 'unknown';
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

function checkAiIpRateLimit(ip) {
  const now = Date.now();
  const windowStart = now - IP_WINDOW_MS;

  if (aiIpHits.size > 1000) {
    for (const [key, list] of aiIpHits.entries()) {
      const fresh = list.filter((t) => t > windowStart);
      if (fresh.length === 0) aiIpHits.delete(key);
      else aiIpHits.set(key, fresh);
    }
  }

  const recent = (aiIpHits.get(ip) || []).filter((t) => t > windowStart);
  if (recent.length >= IP_MAX_REQUESTS) {
    aiIpHits.set(ip, recent);
    return false;
  }

  recent.push(now);
  aiIpHits.set(ip, recent);
  return true;
}

/**
 * Consulta la cuota diaria actual sin consumir un uso.
 */
export async function getAiQuotaStatus(storeId) {
  loadLocalEnv();
  const sql = getDb();

  const [storeRows, countRows] = await Promise.all([
    sql`SELECT daily_ai_limit FROM stores WHERE id = ${storeId} LIMIT 1`,
    sql`
      SELECT COUNT(*)::int AS used
      FROM ai_usage_logs
      WHERE store_id = ${storeId}
        AND created_at >= CURRENT_DATE
    `,
  ]);

  const limit = Math.max(0, Number(storeRows[0]?.daily_ai_limit ?? 10));
  const used = Math.max(0, Number(countRows[0]?.used ?? 0));
  const remaining = Math.max(0, limit - used);

  return { used, remaining, limit };
}

/**
 * Verifica rate-limit por IP (5/min) y cuota diaria de la tienda en `ai_usage_logs`
 * (comparando contra `stores.daily_ai_limit`). Si pasa, registra el uso y devuelve
 * `{ ok: true, used, remaining, limit, logId }`.
 */
export async function checkAndConsumeAiQuota(storeId, actionType, req = null) {
  loadLocalEnv();

  if (!VALID_ACTIONS.has(actionType)) {
    return {
      ok: false,
      status: 400,
      error: 'Tipo de acción de IA inválido.',
    };
  }

  // 1. Rate limit por IP (máx 5 peticiones por minuto)
  const ip = getClientIp(req);
  if (!checkAiIpRateLimit(ip)) {
    return {
      ok: false,
      status: 429,
      error: 'Demasiadas solicitudes de IA en el último minuto (máx. 5/min). Espera unos segundos.',
    };
  }

  // 2. Cuota diaria por tienda contra stores.daily_ai_limit
  const sql = getDb();
  const [storeRows, countRows] = await Promise.all([
    sql`SELECT daily_ai_limit FROM stores WHERE id = ${storeId} LIMIT 1`,
    sql`
      SELECT COUNT(*)::int AS used
      FROM ai_usage_logs
      WHERE store_id = ${storeId}
        AND created_at >= CURRENT_DATE
    `,
  ]);

  const limit = Math.max(0, Number(storeRows[0]?.daily_ai_limit ?? 10));
  const used = Math.max(0, Number(countRows[0]?.used ?? 0));

  if (used >= limit) {
    return {
      ok: false,
      status: 429,
      error: `Has alcanzado tus ${limit} usos diarios de IA. Se renuevan mañana.`,
      quota: { used, remaining: 0, limit },
    };
  }

  const inserted = await sql`
    INSERT INTO ai_usage_logs (store_id, action_type)
    VALUES (${storeId}, ${actionType})
    RETURNING id
  `;

  const nextUsed = used + 1;
  return {
    ok: true,
    logId: inserted[0]?.id || null,
    used: nextUsed,
    remaining: Math.max(0, limit - nextUsed),
    limit,
  };
}

/**
 * Revierte el registro de cuota si Gemini devolvió un fallo de red/proveedor.
 */
export async function refundAiQuotaLog(logId) {
  if (!logId) return;
  try {
    const sql = getDb();
    await sql`DELETE FROM ai_usage_logs WHERE id = ${logId}`;
  } catch {
    // Silencioso
  }
}
