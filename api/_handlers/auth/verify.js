import { getDb } from '../../_lib/db.js';
import {
  hashToken,
  normalizeEmail,
  resolveRoleForEmail,
  setSessionCookie,
  signSessionToken,
} from '../../_lib/auth.js';

function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.statusCode = 405;
    res.end('Method Not Allowed');
    return;
  }

  try {
    const url = new URL(req.url, 'http://localhost');
    const rawToken = url.searchParams.get('token');

    if (!rawToken || rawToken.length < 16) {
      return redirect(res, '/login?error=enlace_invalido');
    }

    const sql = getDb();
    const tokenHash = hashToken(rawToken);

    // Consumo atómico de un solo uso verificando used_at IS NULL y expiración (máx 15 min)
    const consumed = await sql`
      UPDATE magic_tokens
      SET used = TRUE, used_at = NOW()
      WHERE token_hash = ${tokenHash}
        AND used = FALSE
        AND used_at IS NULL
        AND expires_at > NOW()
      RETURNING email
    `;

    if (!consumed.length) {
      return redirect(res, '/login?error=enlace_expirado');
    }

    const email = normalizeEmail(consumed[0].email);
    const desiredRole = resolveRoleForEmail(email);

    const existing = await sql`
      SELECT id, email, role, email_verified
      FROM users
      WHERE LOWER(email) = ${email}
      LIMIT 1
    `;

    let user;
    if (existing.length > 0) {
      const current = existing[0];
      const nextRole = desiredRole === 'super_admin' ? 'super_admin' : current.role;
      if (current.role !== nextRole || current.email !== email || current.email_verified !== true) {
        const updated = await sql`
          UPDATE users
          SET role = ${nextRole}, email = ${email}, email_verified = TRUE
          WHERE id = ${current.id}
          RETURNING id, email, role
        `;
        user = updated[0];
      } else {
        user = current;
      }
    } else {
      const inserted = await sql`
        INSERT INTO users (email, role, email_verified)
        VALUES (${email}, ${desiredRole}, TRUE)
        RETURNING id, email, role
      `;
      user = inserted[0];
    }

    const sessionJwt = await signSessionToken({
      userId: user.id,
      email: normalizeEmail(user.email),
      role: user.role,
    });

    setSessionCookie(res, sessionJwt, req);
    return redirect(res, '/admin');
  } catch (err) {
    console.error('[verify] Error:', err);
    return redirect(res, '/login?error=error_verificacion');
  }
}
