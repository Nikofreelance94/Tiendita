import { getDb } from '../../_lib/db.js';
import {
  hashPassword,
  isValidEmail,
  normalizeEmail,
  readJsonBody,
  resolveRoleForEmail,
  sendJson,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from '../../_lib/auth.js';
import {
  checkPasswordLockout,
  checkWindowRateLimit,
  clearPasswordFailures,
  getClientIp,
  recordPasswordFailure,
} from '../../_lib/rateLimit.js';

const PASSWORD_MAX_FAILURES = 5;
const PASSWORD_LOCK_SECONDS = 15 * 60; // 15 minutos
const REGISTER_MAX_ATTEMPTS = 5;
const REGISTER_WINDOW_SECONDS = 15 * 60;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Método no permitido.' });
  }

  try {
    const body = await readJsonBody(req);
    const email = normalizeEmail(body.email);
    const password = String(body.password || '');
    const mode = body.mode === 'register' ? 'register' : 'login';

    if (!isValidEmail(email)) {
      return sendJson(res, 400, { error: 'Ingresa un correo electrónico válido.' });
    }

    if (password.length < 8) {
      return sendJson(res, 400, {
        error: 'La contraseña debe tener al menos 8 caracteres.',
      });
    }

    if (password.length > 128) {
      return sendJson(res, 400, { error: 'La contraseña es demasiado larga.' });
    }

    const sql = getDb();
    const desiredRole = resolveRoleForEmail(email);
    const clientIp = getClientIp(req);
    const lockoutKeys = [`pw:email:${email}`, `pw:ip_email:${clientIp}:${email}`];

    if (mode === 'register') {
      const regRate = await checkWindowRateLimit({
        key: `pw:reg:ip:${clientIp}`,
        maxAttempts: REGISTER_MAX_ATTEMPTS,
        windowSeconds: REGISTER_WINDOW_SECONDS,
      });
      if (!regRate.allowed) {
        res.setHeader('Retry-After', String(regRate.retryAfterSeconds));
        return sendJson(res, 429, {
          error: 'Demasiados intentos de registro desde tu conexión. Espera 15 minutos e intenta de nuevo.',
        });
      }

      const existing = await sql`
        SELECT id, password_hash
        FROM users
        WHERE LOWER(email) = ${email}
        LIMIT 1
      `;

      if (existing.length > 0) {
        const hasPassword = Boolean(String(existing[0].password_hash || '').trim());
        return sendJson(res, 409, {
          error: hasPassword
            ? 'Ya existe una cuenta con este correo. Inicia sesión, usa Google o pide un Enlace Mágico.'
            : 'Esta cuenta fue creada con Google o enlace mágico. Ingresa con Google o pide un enlace a tu correo para entrar.',
        });
      }

      const passwordHash = hashPassword(password);
      // Cuentas creadas por contraseña inician con email_verified = FALSE para prevenir pre-account takeover con Google OAuth
      const inserted = await sql`
        INSERT INTO users (email, password_hash, role, email_verified)
        VALUES (${email}, ${passwordHash}, ${desiredRole}, FALSE)
        RETURNING id, email, role
      `;

      const user = inserted[0];
      const token = await signSessionToken({
        userId: user.id,
        email: normalizeEmail(user.email),
        role: user.role,
      });
      setSessionCookie(res, token, req);

      return sendJson(res, 201, {
        ok: true,
        user: {
          id: user.id,
          email: normalizeEmail(user.email),
          role: user.role,
          has_password: true,
        },
      });
    }

    // Modo login — verificar bloqueo por intentos fallidos (15 min tras 5 fallos)
    const lockout = await checkPasswordLockout(lockoutKeys);
    if (lockout.blocked) {
      res.setHeader('Retry-After', String(lockout.retryAfterSeconds));
      return sendJson(res, 429, {
        error:
          'Demasiados intentos fallidos. Espera 15 minutos antes de intentar nuevamente o ingresa con Google.',
      });
    }

    // Buscar cuenta case-insensitive por LOWER(email)
    const rows = await sql`
      SELECT id, email, password_hash, role
      FROM users
      WHERE LOWER(email) = ${email}
      LIMIT 1
    `;

    if (!rows.length) {
      const fail = await recordPasswordFailure({
        keys: lockoutKeys,
        maxFailures: PASSWORD_MAX_FAILURES,
        windowSeconds: PASSWORD_LOCK_SECONDS,
        blockSeconds: PASSWORD_LOCK_SECONDS,
      });
      if (fail.blocked) {
        res.setHeader('Retry-After', String(fail.retryAfterSeconds));
        return sendJson(res, 429, {
          error:
            'Demasiados intentos fallidos. Tu acceso por contraseña quedó bloqueado por 15 minutos.',
        });
      }
      return sendJson(res, 401, {
        error: 'Correo o contraseña incorrectos.',
      });
    }

    const user = rows[0];
    const storedHash = String(user.password_hash || '').trim();
    if (!storedHash) {
      await recordPasswordFailure({
        keys: lockoutKeys,
        maxFailures: PASSWORD_MAX_FAILURES,
        windowSeconds: PASSWORD_LOCK_SECONDS,
        blockSeconds: PASSWORD_LOCK_SECONDS,
      });
      return sendJson(res, 401, {
        error:
          'Esta cuenta fue creada con Google o enlace mágico. Ingresa con Google o pide un enlace a tu correo para entrar.',
      });
    }

    const valid = verifyPassword(password, storedHash);
    if (!valid) {
      const fail = await recordPasswordFailure({
        keys: lockoutKeys,
        maxFailures: PASSWORD_MAX_FAILURES,
        windowSeconds: PASSWORD_LOCK_SECONDS,
        blockSeconds: PASSWORD_LOCK_SECONDS,
      });
      if (fail.blocked) {
        res.setHeader('Retry-After', String(fail.retryAfterSeconds));
        return sendJson(res, 429, {
          error:
            'Demasiados intentos fallidos. Tu acceso por contraseña quedó bloqueado por 15 minutos.',
        });
      }
      return sendJson(res, 401, {
        error: 'Correo o contraseña incorrectos.',
      });
    }

    await clearPasswordFailures(lockoutKeys);

    let finalRole = user.role;
    const normalizedStoredEmail = normalizeEmail(user.email);
    if (
      (desiredRole === 'super_admin' && user.role !== 'super_admin') ||
      user.email !== normalizedStoredEmail
    ) {
      finalRole = desiredRole === 'super_admin' ? 'super_admin' : user.role;
      await sql`
        UPDATE users
        SET role = ${finalRole}, email = ${normalizedStoredEmail}
        WHERE id = ${user.id}
      `;
    }

    const token = await signSessionToken({
      userId: user.id,
      email: normalizedStoredEmail,
      role: finalRole,
    });
    setSessionCookie(res, token, req);

    return sendJson(res, 200, {
      ok: true,
      user: {
        id: user.id,
        email: normalizedStoredEmail,
        role: finalRole,
        has_password: true,
      },
    });
  } catch (err) {
    console.error('[password] Error:', err);
    return sendJson(res, 500, {
      error: 'Error al procesar el inicio de sesión.',
    });
  }
}
