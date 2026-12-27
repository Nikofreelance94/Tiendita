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

    if (mode === 'register') {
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
      const inserted = await sql`
        INSERT INTO users (email, password_hash, role)
        VALUES (${email}, ${passwordHash}, ${desiredRole})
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

    // Modo login (siempre case-insensitive por LOWER(email))
    const rows = await sql`
      SELECT id, email, password_hash, role
      FROM users
      WHERE LOWER(email) = ${email}
      LIMIT 1
    `;

    if (!rows.length) {
      return sendJson(res, 401, {
        error: 'Correo o contraseña incorrectos.',
      });
    }

    const user = rows[0];
    const storedHash = String(user.password_hash || '').trim();
    if (!storedHash) {
      return sendJson(res, 401, {
        error:
          'Esta cuenta fue creada con Google o enlace mágico. Ingresa con Google o pide un enlace a tu correo para entrar.',
      });
    }

    const valid = verifyPassword(password, storedHash);
    if (!valid) {
      return sendJson(res, 401, {
        error: 'Correo o contraseña incorrectos.',
      });
    }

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
