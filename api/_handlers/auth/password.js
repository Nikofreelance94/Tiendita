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
        SELECT id FROM users WHERE email = ${email} LIMIT 1
      `;
      if (existing.length > 0) {
        return sendJson(res, 409, {
          error: 'Ya existe una cuenta con este correo. Inicia sesión o usa el Enlace Mágico.',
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
        email: user.email,
        role: user.role,
      });
      setSessionCookie(res, token);

      return sendJson(res, 201, {
        ok: true,
        user: { id: user.id, email: user.email, role: user.role },
      });
    }

    // Modo login
    const rows = await sql`
      SELECT id, email, password_hash, role
      FROM users
      WHERE email = ${email}
      LIMIT 1
    `;

    if (!rows.length) {
      return sendJson(res, 401, {
        error: 'Correo o contraseña incorrectos.',
      });
    }

    const user = rows[0];
    if (!user.password_hash) {
      return sendJson(res, 401, {
        error: 'Esta cuenta fue creada con Enlace Mágico. Ingresa usando la pestaña "Enlace Mágico".',
      });
    }

    const valid = verifyPassword(password, user.password_hash);
    if (!valid) {
      return sendJson(res, 401, {
        error: 'Correo o contraseña incorrectos.',
      });
    }

    let finalRole = user.role;
    if (desiredRole === 'super_admin' && user.role !== 'super_admin') {
      await sql`
        UPDATE users SET role = 'super_admin'
        WHERE id = ${user.id}
      `;
      finalRole = 'super_admin';
    }

    const token = await signSessionToken({
      userId: user.id,
      email: user.email,
      role: finalRole,
    });
    setSessionCookie(res, token);

    return sendJson(res, 200, {
      ok: true,
      user: { id: user.id, email: user.email, role: finalRole },
    });
  } catch (err) {
    console.error('[password] Error:', err);
    return sendJson(res, 500, {
      error: 'Error al procesar el inicio de sesión.',
    });
  }
}
