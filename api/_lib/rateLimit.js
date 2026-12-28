import { getDb } from './db.js';

/**
 * Extrae la IP del cliente desde encabezados de Vercel / proxy.
 */
export function getClientIp(req) {
  if (!req?.headers) return 'unknown';
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 64);
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim().slice(0, 64);
  }
  return String(req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

/**
 * Limpieza ligera y probabilística de registros antiguos en `rate_limits`
 * para mantener la tabla pequeña sin penalizar cada request.
 */
async function maybeCleanupRateLimits(sql) {
  if (Math.random() > 0.12) return;
  try {
    await sql`
      DELETE FROM rate_limits
      WHERE updated_at < NOW() - INTERVAL '2 hours'
        AND (blocked_until IS NULL OR blocked_until < NOW())
    `;
  } catch {
    // Nunca interrumpir el flujo principal por limpieza diferida
  }
}

/**
 * Rate limit atómico por ventana fija en Neon (`rate_limits`).
 * Incrementa el contador y devuelve `{ allowed, attempts, retryAfterSeconds }`.
 */
export async function checkWindowRateLimit({ key, maxAttempts, windowSeconds }) {
  const sql = getDb();
  const cleanKey = String(key || '').slice(0, 200);
  const limit = Math.max(1, Number(maxAttempts) || 1);
  const windowSec = Math.max(1, Number(windowSeconds) || 60);

  await maybeCleanupRateLimits(sql);

  const rows = await sql`
    INSERT INTO rate_limits (key, attempts, window_start, blocked_until, updated_at)
    VALUES (${cleanKey}, 1, NOW(), NULL, NOW())
    ON CONFLICT (key) DO UPDATE
    SET
      attempts = CASE
        WHEN rate_limits.window_start + (${windowSec} * INTERVAL '1 second') <= NOW() THEN 1
        ELSE rate_limits.attempts + 1
      END,
      window_start = CASE
        WHEN rate_limits.window_start + (${windowSec} * INTERVAL '1 second') <= NOW() THEN NOW()
        ELSE rate_limits.window_start
      END,
      updated_at = NOW()
    RETURNING
      attempts,
      GREATEST(
        1,
        CEIL(EXTRACT(EPOCH FROM (window_start + (${windowSec} * INTERVAL '1 second') - NOW())))
      )::int AS retry_after
  `;

  const row = rows[0] || { attempts: 1, retry_after: windowSec };
  return {
    allowed: Number(row.attempts) <= limit,
    attempts: Number(row.attempts),
    retryAfterSeconds: Math.max(1, Number(row.retry_after) || windowSec),
  };
}

/**
 * Comprueba si alguna de las claves de contraseña está actualmente bloqueada.
 */
export async function checkPasswordLockout(keys) {
  const cleanKeys = Array.from(
    new Set((keys || []).map((k) => String(k || '').trim().slice(0, 200)).filter(Boolean))
  );
  if (cleanKeys.length === 0) return { blocked: false, retryAfterSeconds: 0 };

  const sql = getDb();
  const rows = await sql`
    SELECT
      MAX(
        GREATEST(1, CEIL(EXTRACT(EPOCH FROM (blocked_until - NOW()))))
      )::int AS retry_after
    FROM rate_limits
    WHERE key = ANY(${cleanKeys}::text[])
      AND blocked_until IS NOT NULL
      AND blocked_until > NOW()
  `;

  const retryAfter = Number(rows[0]?.retry_after || 0);
  if (retryAfter > 0) {
    return { blocked: true, retryAfterSeconds: retryAfter };
  }
  return { blocked: false, retryAfterSeconds: 0 };
}

/**
 * Registra un fallo de contraseña y bloquea durante `blockSeconds` al alcanzar `maxFailures`.
 */
export async function recordPasswordFailure({
  keys,
  maxFailures = 5,
  windowSeconds = 900,
  blockSeconds = 900,
}) {
  const cleanKeys = Array.from(
    new Set((keys || []).map((k) => String(k || '').trim().slice(0, 200)).filter(Boolean))
  );
  if (cleanKeys.length === 0) {
    return { blocked: false, attempts: 0, retryAfterSeconds: 0 };
  }

  const sql = getDb();
  await maybeCleanupRateLimits(sql);

  let maxSeenAttempts = 0;
  let isBlocked = false;

  for (const key of cleanKeys) {
    const rows = await sql`
      INSERT INTO rate_limits (key, attempts, window_start, blocked_until, updated_at)
      VALUES (${key}, 1, NOW(), NULL, NOW())
      ON CONFLICT (key) DO UPDATE
      SET
        attempts = CASE
          WHEN rate_limits.blocked_until IS NOT NULL AND rate_limits.blocked_until <= NOW() THEN 1
          WHEN rate_limits.window_start + (${windowSeconds} * INTERVAL '1 second') <= NOW() THEN 1
          ELSE rate_limits.attempts + 1
        END,
        window_start = CASE
          WHEN rate_limits.blocked_until IS NOT NULL AND rate_limits.blocked_until <= NOW() THEN NOW()
          WHEN rate_limits.window_start + (${windowSeconds} * INTERVAL '1 second') <= NOW() THEN NOW()
          ELSE rate_limits.window_start
        END,
        blocked_until = CASE
          WHEN (
            CASE
              WHEN rate_limits.blocked_until IS NOT NULL AND rate_limits.blocked_until <= NOW() THEN 1
              WHEN rate_limits.window_start + (${windowSeconds} * INTERVAL '1 second') <= NOW() THEN 1
              ELSE rate_limits.attempts + 1
            END
          ) >= ${maxFailures}
          THEN NOW() + (${blockSeconds} * INTERVAL '1 second')
          ELSE NULL
        END,
        updated_at = NOW()
      RETURNING attempts, blocked_until IS NOT NULL AND blocked_until > NOW() AS is_blocked
    `;
    const row = rows[0];
    if (row) {
      maxSeenAttempts = Math.max(maxSeenAttempts, Number(row.attempts) || 0);
      if (row.is_blocked) isBlocked = true;
    }
  }

  return {
    blocked: isBlocked,
    attempts: maxSeenAttempts,
    retryAfterSeconds: isBlocked ? blockSeconds : 0,
  };
}

/**
 * Limpia el historial de fallos tras un inicio de sesión exitoso.
 */
export async function clearPasswordFailures(keys) {
  const cleanKeys = Array.from(
    new Set((keys || []).map((k) => String(k || '').trim().slice(0, 200)).filter(Boolean))
  );
  if (cleanKeys.length === 0) return;

  try {
    const sql = getDb();
    await sql`
      DELETE FROM rate_limits
      WHERE key = ANY(${cleanKeys}::text[])
    `;
  } catch {
    // No bloquear login si falla la limpieza
  }
}
